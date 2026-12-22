import { releaseProxy, transfer } from 'abslink'
import { wrap } from 'abslink/w3c'

import Worker from './pgs.worker?worker'

import type PGSRenderer from './pgs.worker'
import type { Frame, Renderer } from './subtitles'
import type { Remote } from 'abslink'

export default class PGS implements Renderer {
  canvas = document.createElement('canvas')
  worker = new Worker({ name: 'pgs' })
  ready
  renderer?: Remote<PGSRenderer>
  timeOffset = 0
  time
  seekTime
  busy = false
  destroyed = false
  video

  constructor (anchor: HTMLElement, source: File | string, video?: HTMLVideoElement, frame?: Frame) {
    this.video = video
    // no new frame comes while paused, so start with the one on screen
    this.time = this.seekTime = video?.currentTime ?? frame?.mediaTime ?? 0
    this.canvas.className = 'PGS size-full object-contain pointer-events-none absolute inset-0'
    anchor.after(this.canvas)
    const canvas = this.canvas.transferControlToOffscreen()
    const Renderer = wrap<typeof PGSRenderer>(this.worker)
    this.ready = new Renderer(source, transfer(canvas, [canvas])).then((renderer: unknown) => {
      this.renderer = renderer as Remote<PGSRenderer>
      this._demandRender()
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

  async render ({ mediaTime }: Frame) {
    if (Math.abs(mediaTime - this.time) > 1) this.seekTime = mediaTime
    this.time = mediaTime
    await this._demandRender()
  }

  // a line that started before the last seek can be stale, the sets after it were never parsed
  // the video element keeps its played ranges, the bunny player has none, so a jump in time counts as a seek there
  _since () {
    if (!this.video) return this.seekTime
    const { played, currentTime } = this.video
    for (let i = 0; i < played.length; ++i) {
      if (played.start(i) <= currentTime && currentTime <= played.end(i)) return played.start(i)
    }
    return this.time
  }

  async _demandRender () {
    if (!this.renderer || this.busy) return
    this.busy = true
    const { time, timeOffset } = this
    try {
      await this.renderer.render(time + timeOffset, this._since() + timeOffset)
    } catch (e) {
      console.error(e)
    } finally {
      this.busy = false
    }
    if (this.time !== time && !this.destroyed) await this._demandRender()
  }

  // pgs keeps the frame size of the disc, encodes often crop the bars, so center it over the video
  drawTo (context: CanvasRenderingContext2D, width: number, height: number) {
    const { canvas } = this
    if (!canvas.width || !canvas.height) return
    const scale = Math.max(width / canvas.width, height / canvas.height)
    const scaledWidth = canvas.width * scale
    const scaledHeight = canvas.height * scale
    context.drawImage(canvas, (width - scaledWidth) / 2, (height - scaledHeight) / 2, scaledWidth, scaledHeight)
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
