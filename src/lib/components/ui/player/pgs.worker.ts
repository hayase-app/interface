import { expose } from 'abslink/w3c'
import { concat } from 'uint8-util'

interface Bitmap { width: number, height: number, data: Uint8Array }

interface DisplaySet {
  pts: number
  width: number
  height: number
  epochStart: boolean
  paletteId: number
  objects: Array<{ id: number, x: number, y: number, crop?: [number, number, number, number] }>
  palettes: Map<number, Uint32Array>
  bitmaps: Map<number, Bitmap>
}

const u16 = (data: Uint8Array, offset: number) => (data[offset]! << 8) | data[offset + 1]!
// pts counts at 90 kHz
const CLOCK = 90000

const readComposition = (pts: number, data: Uint8Array): DisplaySet => {
  const objects: DisplaySet['objects'] = []
  for (let index = 0, offset = 11; index < data[10]!; ++index) {
    const cropped = data[offset + 3]! & 0x80
    objects.push({
      id: u16(data, offset),
      x: u16(data, offset + 4),
      y: u16(data, offset + 6),
      crop: cropped ? [u16(data, offset + 8), u16(data, offset + 10), u16(data, offset + 12), u16(data, offset + 14)] : undefined
    })
    offset += cropped ? 16 : 8
  }
  return { pts, width: u16(data, 0), height: u16(data, 2), epochStart: data[7] === 0x80, paletteId: data[9]!, objects, palettes: new Map(), bitmaps: new Map() }
}

const readPalette = (set: DisplaySet, data: Uint8Array) => {
  const rgba = new Uint8ClampedArray(256 * 4)
  // hd uses bt.709, sd uses bt.601, both limited range
  const [rv, gu, gv, bu] = set.height > 576 ? [1.793, 0.213, 0.533, 2.112] : [1.596, 0.392, 0.813, 2.017]
  for (let offset = 2; offset + 5 <= data.length; offset += 5) {
    const y = 1.164 * (data[offset + 1]! - 16)
    const v = data[offset + 2]! - 128
    const u = data[offset + 3]! - 128
    const out = data[offset]! * 4
    rgba[out] = y + rv * v
    rgba[out + 1] = y - gu * u - gv * v
    rgba[out + 2] = y + bu * u
    rgba[out + 3] = data[offset + 4]!
  }
  set.palettes.set(data[0]!, new Uint32Array(rgba.buffer))
}

const readObject = (set: DisplaySet, data: Uint8Array) => {
  const id = u16(data, 0)
  // the first fragment carries the size, the rest only append data
  if (data[3]! & 0x80) {
    set.bitmaps.set(id, { width: u16(data, 7), height: u16(data, 9), data: data.slice(11) })
  } else {
    const bitmap = set.bitmaps.get(id)
    if (bitmap) bitmap.data = concat([bitmap.data, data.subarray(4)])
  }
}

export default class PGSRenderer {
  // sorted by pts, display sets arrive in whatever order the torrent client parses them
  displaySets: DisplaySet[] = []
  shown?: DisplaySet
  time = 0
  since = 0
  loaded = false
  canvas: OffscreenCanvas
  context: OffscreenCanvasRenderingContext2D
  // one page for every object, grown to the largest one
  page = new OffscreenCanvas(1, 1)
  pageContext = this.page.getContext('2d')!
  pixels = new Uint32Array(1)
  image = new ImageData(new Uint8ClampedArray(this.pixels.buffer), 1, 1)

  constructor (source: File | string, canvas: OffscreenCanvas) {
    this.canvas = canvas
    this.context = canvas.getContext('2d', { desynchronized: true })!
    this.context.imageSmoothingEnabled = false
    this._load(source).catch(console.error)
  }

  render (time: number, since: number) {
    this.time = time
    this.since = since
    this._render()
  }

  _render () {
    const index = this._after(this.time * CLOCK) - 1
    const set = this.displaySets[index]
    // a set stays up until the next one, which is unknown if the video between them was skipped and the stream is still open
    if (set && !this.loaded && set.pts < this.since * CLOCK) return this._draw(undefined, -1)
    this._draw(set, index)
  }

  // index of the first set that starts after pts
  _after (pts: number) {
    let low = 0
    let high = this.displaySets.length
    while (low < high) {
      const middle = (low + high) >>> 1
      if (this.displaySets[middle]!.pts > pts) high = middle
      else low = middle + 1
    }
    return low
  }

  // objects and palettes can come from an earlier set of the same epoch
  _find <T> (index: number, pick: (set: DisplaySet) => T | undefined) {
    for (let i = index; i >= 0; --i) {
      const found = pick(this.displaySets[i]!)
      if (found) return found
      if (this.displaySets[i]!.epochStart) return
    }
  }

  _draw (set: DisplaySet | undefined, index: number) {
    if (set === this.shown) return
    this.shown = set
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height)
    if (!set) return

    if (this.canvas.width !== set.width || this.canvas.height !== set.height) {
      this.canvas.width = set.width
      this.canvas.height = set.height
    }

    const palette = this._find(index, earlier => earlier.palettes.get(set.paletteId))
    if (!palette) return

    // every object goes into one page, so the pixels upload once with one putImageData
    const placed: Array<{ object: DisplaySet['objects'][number], bitmap: Bitmap, top: number, lines: number }> = []
    let width = 0
    let height = 0
    for (const object of set.objects) {
      const bitmap = this._find(index, earlier => earlier.bitmaps.get(object.id))
      if (!bitmap?.width || !bitmap.height) continue
      placed.push({ object, bitmap, top: height, lines: 0 })
      width = Math.max(width, bitmap.width)
      height += bitmap.height
    }
    if (!placed.length) return

    // a resize clears the page, so only the side that grows changes
    const { page } = this
    if (width > page.width || height > page.height) {
      if (width > page.width) page.width = width
      if (height > page.height) page.height = height
      this.pixels = new Uint32Array(page.width * page.height)
      this.image = new ImageData(new Uint8ClampedArray(this.pixels.buffer), page.width, page.height)
    }

    const { pixels } = this
    for (const item of placed) {
      const { width, height, data } = item.bitmap
      // run length coding, a zero byte starts a run of one color or ends the line
      let line = 0
      for (let offset = 0, pixel = item.top * page.width; offset < data.length && line < height;) {
        const byte = data[offset++]!
        if (byte) {
          pixels[pixel++] = palette[byte]!
          continue
        }
        const flags = data[offset++]!
        if (!flags) {
          const start = (item.top + line++) * page.width
          pixels.fill(0, pixel, start + width)
          pixel = start + page.width
          continue
        }
        const length = flags & 0x40 ? ((flags & 0x3f) << 8) | data[offset++]! : flags & 0x3f
        const color = flags & 0x80 ? palette[data[offset++]!]! : palette[0]!
        pixels.fill(color, pixel, pixel + length)
        pixel += length
      }
      item.lines = line
    }

    this.pageContext.putImageData(this.image, 0, 0, 0, 0, width, height)
    for (const { object, bitmap, top, lines } of placed) {
      const [cropX, cropY, cropWidth, cropHeight] = object.crop ?? [0, 0, bitmap.width, bitmap.height]
      // a bitmap that ends early leaves stale rows in the page
      const rows = Math.min(cropHeight, lines - cropY)
      if (rows > 0) this.context.drawImage(page, cropX, top + cropY, cropWidth, rows, object.x, object.y, cropWidth, rows)
    }
  }

  _add (set: DisplaySet) {
    const index = this._after(set.pts)
    if (this.displaySets[index - 1]?.pts !== set.pts) this.displaySets.splice(index, 0, set)
  }

  async _load (source: File | string) {
    let current: DisplaySet | undefined
    let pts = 0
    let buffer = new Uint8Array(0)
    const stream = typeof source === 'string' ? (await fetch(source)).body! : source.stream()
    for await (const chunk of stream) {
      buffer = buffer.length ? concat([buffer, chunk]) : chunk
      let offset = 0
      while (true) {
        // .sup puts a PG header with the pts before every segment, the torrent client only before the first of a block
        // no segment type is 0x50, so a P is always a header
        const header = buffer[offset] === 0x50 ? 10 : 0
        if (offset + header + 3 > buffer.length) break
        const end = offset + header + 3 + u16(buffer, offset + header + 1)
        if (end > buffer.length) break
        if (header) pts = u16(buffer, offset + 2) * 0x10000 + u16(buffer, offset + 4)
        const data = buffer.subarray(offset + header + 3, end)
        const type = buffer[offset + header]
        if (type === 0x16) {
          current = readComposition(pts, data)
        } else if (current && type === 0x14) {
          readPalette(current, data)
        } else if (current && type === 0x15) {
          readObject(current, data)
        } else if (current && type === 0x80) {
          this._add(current)
          current = undefined
        }
        offset = end
      }
      buffer = buffer.subarray(offset)
      // an earlier set can carry the palette or objects of the one on screen
      this.shown = undefined
      this._render()
    }
    this.loaded = true
    this._render()
  }
}

expose(PGSRenderer)
