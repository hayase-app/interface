import { releaseProxy, transfer } from 'abslink'
import { wrap } from 'abslink/w3c'

import Worker from './pgs.worker?worker'

import type PGSRenderer from './pgs.worker'
import type { Frame, Renderer } from './subtitles'
import type { Remote } from 'abslink'

// parsing and drawing happen in a worker, this only sends the time of each frame
export default class PGS implements Renderer {
  canvas = document.createElement('canvas')
  worker = new Worker({ name: 'pgs' })
  ready: Promise<void>
  renderer?: Remote<PGSRenderer>
  timeOffset = 0
  time = 0
  since = 0
  lastTime = 0
  seekTime = 0
  busy = false
  destroyed = false
  video?: HTMLVideoElement

  constructor (anchor: HTMLElement, source: File | string, video?: HTMLVideoElement) {
    this.video = video
    this.canvas.className = 'PGS size-full object-contain pointer-events-none absolute inset-0'
    anchor.after(this.canvas)
    const canvas = this.canvas.transferControlToOffscreen()
    const Renderer = wrap<typeof PGSRenderer>(this.worker)
    this.ready = new Renderer(source, transfer(canvas, [canvas])).then((renderer: unknown) => {
      this.renderer = renderer as Remote<PGSRenderer>
    })
    if (video) {
      const loop = (_now: number, frame: Frame) => {
        if (this.destroyed) return
        this.render(frame)
        video.requestVideoFrameCallback(loop)
      }
      video.requestVideoFrameCallback(loop)
    }
  }

  async render ({ mediaTime: time }: Frame) {
    // a line that started before the last seek can be stale, the sets after it were never parsed
    // the video element keeps its played ranges, the bunny player has none, so a jump in time counts as a seek there
    let since = time
    if (this.video) {
      const { played, currentTime } = this.video
      for (let i = 0; i < played.length; ++i) {
        if (played.start(i) <= currentTime && currentTime <= played.end(i)) since = played.start(i)
      }
    } else {
      if (Math.abs(time - this.lastTime) > 1) this.seekTime = time
      since = this.seekTime
    }
    this.lastTime = time
    this.time = time + this.timeOffset
    this.since = since + this.timeOffset
    await this._demandRender()
  }

  // one frame in flight, frames that come in the meantime only leave the newest time
  async _demandRender () {
    if (!this.renderer || this.busy) return
    this.busy = true
    const { time, since } = this
    try {
      await this.renderer.render(time, since)
    } catch (e) {
      console.error(e)
    } finally {
      this.busy = false
    }
    if (this.time !== time && !this.destroyed) await this._demandRender()
  }

  // pgs keeps the frame size of the disc, encodes often crop the video, so center it at the same width
  drawTo (context: CanvasRenderingContext2D, width: number, height: number) {
    if (!this.canvas.width) return
    const scaledHeight = this.canvas.height * width / this.canvas.width
    context.drawImage(this.canvas, 0, (height - scaledHeight) / 2, width, scaledHeight)
  }

  async destroy () {
    this.destroyed = true
    this.canvas.remove()
    try {
      await this.ready
      await this.renderer?.[releaseProxy]()
    } finally {
      this.worker.terminate()
    }
  }
}
