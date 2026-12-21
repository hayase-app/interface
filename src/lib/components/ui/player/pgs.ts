import Worker from './pgs.worker?worker'

// parsing and drawing happen in a worker, this only sends the time of each frame
export default class PGS {
  canvas = document.createElement('canvas')
  worker = new Worker({ name: 'pgs' })
  timeOffset = 0
  lastTime = 0
  seekTime = 0
  destroyed = false
  video?: HTMLVideoElement

  constructor (url: string, anchor: HTMLElement, video?: HTMLVideoElement) {
    this.video = video
    this.canvas.className = 'PGS size-full object-contain pointer-events-none absolute inset-0'
    anchor.after(this.canvas)
    const canvas = this.canvas.transferControlToOffscreen()
    this.worker.postMessage({ url, canvas }, [canvas])
    if (video) {
      const loop = (_now: number, { mediaTime }: VideoFrameCallbackMetadata) => {
        if (this.destroyed) return
        this.render(mediaTime)
        video.requestVideoFrameCallback(loop)
      }
      video.requestVideoFrameCallback(loop)
    }
  }

  render (time: number) {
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
    this.worker.postMessage({ time: time + this.timeOffset, since: since + this.timeOffset })
  }

  // pgs keeps the frame size of the disc, encodes often crop the video, so center it at the same width
  drawTo (context: CanvasRenderingContext2D, width: number, height: number) {
    if (!this.canvas.width) return
    const scaledHeight = this.canvas.height * width / this.canvas.width
    context.drawImage(this.canvas, 0, (height - scaledHeight) / 2, width, scaledHeight)
  }

  destroy () {
    this.destroyed = true
    this.worker.terminate()
    this.canvas.remove()
  }
}
