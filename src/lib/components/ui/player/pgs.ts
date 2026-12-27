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
  timeOffset = 0
  time
  busy = false
  destroyed = false

  constructor (anchor: HTMLElement, source: File | string, video?: HTMLVideoElement, frame?: Frame) {
    // no new frame comes while paused, so start with the one on screen
    this.time = video?.currentTime ?? frame?.mediaTime ?? 0
    this.canvas.className = 'PGS size-full object-contain pointer-events-none absolute inset-0'
    anchor.after(this.canvas)
    const canvas = this.canvas.transferControlToOffscreen()
    const Renderer = wrap<typeof PGSRenderer>(this.worker)
    this.ready = new Renderer(source, transfer(canvas, [canvas])) as unknown as Promise<Remote<PGSRenderer>>
    this._demandRender()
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
    this.time = mediaTime
    await this._demandRender()
  }

  async _demandRender () {
    if (this.busy || this.destroyed) return
    this.busy = true
    const renderer = await this.ready
    const { time, timeOffset } = this
    try {
      await renderer.render(time + timeOffset)
    } catch (e) {
      console.error(e)
    } finally {
      this.busy = false
    }
    if (this.time !== time) await this._demandRender()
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
    const renderer = await this.ready
    await renderer[releaseProxy]()
  }
}
