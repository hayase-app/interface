import JASSUB from 'jassub'
import modernWasmUrl from 'jassub/dist/wasm/jassub-worker-modern.wasm?url'
import wasmUrl from 'jassub/dist/wasm/jassub-worker.wasm?url'
import workerUrl from 'jassub/dist/worker/worker.js?worker&url'
import { get } from 'svelte/store'

import type { Frame, Renderer, SubtitleEvent, Track } from './subtitles'
import type { ASSStyle } from 'jassub/dist/worker/util'

import { type defaults, settings } from '#lib/modules/settings'

export const defaultHeader = `[Script Info]
Title: English (US)
ScriptType: v4.00+
WrapStyle: 0
PlayResX: 1920
PlayResY: 1080
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default, Roboto Medium,52,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,2.6,0,2,20,20,46,1
[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text

`

const STYLE_OVERRIDES: Record<typeof defaults.subtitleStyle, Pick<ASSStyle, 'FontName' |'Spacing' | 'ScaleX'>> = {
  none: {
    FontName: 'Roboto Medium',
    Spacing: 0,
    ScaleX: 1
  },
  gandhisans: {
    FontName: 'Gandhi Sans',
    Spacing: 0.2,
    ScaleX: 0.98
  },
  notosans: {
    FontName: 'Noto Sans',
    Spacing: 0,
    ScaleX: 0.99
  },
  roboto: {
    FontName: 'Roboto Medium',
    Spacing: 0,
    ScaleX: 1
  }
}

const AVAILABLE_FONTS = {
  'Roboto Medium': '/Roboto.woff2',
  'Gandhi Sans': '/GandhiSans-Bold.woff2',
  'Noto Sans': '/NotoSans-Bold.woff2',
  'Noto Sans JP Bold': '/NotoSansJP.woff2',
  'Noto Sans KR Bold': '/NotoSansKR.woff2',
  'Noto Sans HK': '/NotoSansHK.woff2'
}

const LANGUAGE_OVERRIDES: Record<string, string> = {
  jpn: 'Noto Sans JP Bold',
  kor: 'Noto Sans KR Bold',
  chi: 'Noto Sans HK',
  ja: 'Noto Sans JP Bold',
  ko: 'Noto Sans KR Bold',
  zh: 'Noto Sans HK'
}

export default class ASS extends JASSUB implements Renderer {
  style?: typeof defaults.subtitleStyle
  unsubscribe

  constructor (anchor: HTMLElement, fonts: string[], video?: HTMLVideoElement, frame?: Frame) {
    const { subtitleStyle, subtitleRenderHeight } = get(settings)
    const canvas = document.createElement('canvas')
    canvas.className = 'JASSUB size-full object-contain pointer-events-none absolute inset-0'
    anchor.after(canvas)

    super({
      canvas,
      video,
      fonts,
      subContent: defaultHeader,
      maxRenderHeight: parseInt(subtitleRenderHeight) || 0,
      defaultFont: STYLE_OVERRIDES[subtitleStyle].FontName,
      queryFonts: 'localandremote',
      workerUrl,
      modernWasmUrl,
      wasmUrl,
      availableFonts: AVAILABLE_FONTS
    })

    // no new frame comes while paused, so start with the one on screen
    this._lastDemandTime = video ? { mediaTime: video.currentTime, width: video.videoWidth, height: video.videoHeight, expectedDisplayTime: 0 } : frame!

    this.unsubscribe = settings.subscribe(({ subtitleStyle }) => this.setStyle(subtitleStyle))
  }

  async select ({ meta, events }: Track) {
    await this.ready
    if (this._destroyed) return
    // sent all at once, awaited one by one the lines of two tracks mix when switching fast
    await Promise.all([
      this.renderer.setTrack(meta.header?.slice(0, -1) || defaultHeader),
      ...[...events.values()].map(({ text, time, duration }) => this.renderer.processChunk(text, time, duration)),
      this.renderer.setDefaultFont(LANGUAGE_OVERRIDES[meta.language] ?? 'roboto medium')
    ])
    await this.resize(true)
  }

  async resize (...args: Parameters<JASSUB['resize']>) {
    await this.ready
    if (!this._destroyed) await super.resize(...args)
  }

  async addEvent ({ text, time, duration }: SubtitleEvent) {
    await this.ready
    if (!this._destroyed) await this.renderer.processChunk(text, time, duration)
  }

  async addFonts (urls: string[]) {
    await this.ready
    if (!this._destroyed) await this.renderer.addFonts(urls)
  }

  async setStyle (style: typeof defaults.subtitleStyle) {
    if (this.style === style) return
    this.style = style
    await this.ready
    if (this._destroyed) return
    // sent together, or the font of a track selected in between gets overwritten
    if (style === 'none') {
      await Promise.all([this.renderer.disableStyleOverride(), this.renderer.setDefaultFont('roboto medium')])
      return
    }
    const overrideStyle: ASSStyle = {
      Name: 'DialogueStyleOverride',
      FontSize: 72,
      PrimaryColour: 0xFFFFFF00,
      SecondaryColour: 0xFF000000,
      OutlineColour: 0,
      BackColour: 0,
      Bold: 1,
      Italic: 0,
      Underline: 0,
      StrikeOut: 0,
      ScaleY: 1,
      Angle: 0,
      BorderStyle: 1,
      Outline: 4,
      Shadow: 0,
      Alignment: 2,
      MarginL: 135,
      MarginR: 135,
      MarginV: 50,
      Encoding: 1,
      treat_fontname_as_pattern: 0,
      Blur: 0,
      Justify: 0,
      ...STYLE_OVERRIDES[style]
    }
    await Promise.all([this.renderer.styleOverride(overrideStyle), this.renderer.setDefaultFont(overrideStyle.FontName)])
  }

  async render (frame: Frame) {
    await this.ready
    if (!this._destroyed) this.manualRender(frame)
  }

  drawTo (context: CanvasRenderingContext2D, width: number, height: number) {
    context.drawImage(this._canvas, 0, 0, width, height)
  }

  async destroy () {
    this.unsubscribe()
    await super.destroy()
  }
}
