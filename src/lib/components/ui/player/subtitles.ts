import { writable } from 'simple-store-svelte'
import { get } from 'svelte/store'

import ASS, { defaultHeader } from './ass'
import PGS from './pgs'

import type { ResolvedFile } from './resolver'
import type { MediaInfo } from './util'
import type { SubtitleTrack, TorrentFile } from 'native'

import { extensions } from '#lib/modules/extensions'
import native from '#lib/modules/native'
import { settings } from '#lib/modules/settings'
import { fontRx, subRx, subtitleExtensions, toTS } from '#lib/utils'

function detectCJKLanguage (str: string) {
  const japaneseRegex = /[\u3040-\u309f\u30a0-\u30ff]/
  const koreanRegex = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\ud7b0-\ud7ff]/
  const chineseRegex = /[\u4e00-\u9fff\u3400-\u4dbf]/

  for (let i = 0; i < str.length; i += 10000) {
    const chunk = str.slice(i, i + 10000)

    if (japaneseRegex.test(chunk)) return 'jpn'
    if (koreanRegex.test(chunk)) return 'kor'
    if (chineseRegex.test(chunk)) return 'chi'
  }

  return null
}

export interface SubtitleEvent { text: string, time: number, duration: number }
export interface Track { events: Map<string, SubtitleEvent>, meta: SubtitleTrack, file?: File }
export type Frame = Pick<VideoFrameCallbackMetadata, 'mediaTime' | 'width' | 'height' | 'expectedDisplayTime'>

// what the players use, so they never need to know the subtitle format
export interface Renderer {
  timeOffset: number
  render: (frame: Frame) => Promise<void>
  drawTo: (context: CanvasRenderingContext2D, width: number, height: number) => void
  // a pgs renderer loads its own data and is a fixed size, so it has none of these
  select?: (track: Track) => Promise<void>
  addEvent?: (event: SubtitleEvent) => Promise<void>
  addFonts?: (urls: string[]) => Promise<void>
  resize?: (forceRepaint?: boolean, width?: number, height?: number) => Promise<void>
  destroy: () => Promise<void>
}

let lastSelectedTrack: SubtitleTrack | undefined

export default class Subtitles {
  video?: HTMLVideoElement
  canvas?: HTMLCanvasElement
  selected: ResolvedFile
  fonts: string[]
  renderer?: Renderer
  delay = 0
  frame?: Frame
  current = writable<number | string>(-1)
  selectedTrack: number | string = -1
  set = get(settings)

  _tracks = writable<Record<number | string, Track>>({})

  constructor (video: HTMLVideoElement | undefined, otherFiles: TorrentFile[], mediaInfo: MediaInfo, canvas?: HTMLCanvasElement) {
    this.video = video
    this.canvas = canvas
    this.selected = mediaInfo.file
    this.fonts = [...otherFiles.filter(file => fontRx.test(file.name)).map(file => file.url)]

    this.current.subscribe(value => {
      this.selectCaptions(value)
    })

    const subFiles = otherFiles.filter(({ name }) => subRx.test(name))

    const fetchAndLoad = async (file: { url: string, name?: string, language?: string }) => {
      const res = await fetch(file.url)
      const blob = await res.blob()
      await this.addSingleSubtitleFile(new File([blob], file.name ?? new URL(file.url).pathname.split('/').pop() ?? file.url), file.language)
    }

    extensions.subtitlesQuery(mediaInfo.media, mediaInfo.episode).then(async results => {
      for (const { url, language } of results) {
        await fetchAndLoad({ url, language })
      }
    })

    if (subFiles.length === 1) {
      fetchAndLoad(subFiles[0]!)
    } else if (subFiles.length > 1) {
      const videoName = mediaInfo.file.name.substring(0, mediaInfo.file.name.lastIndexOf('.')) || mediaInfo.file.name
      for (const file of subFiles) {
        if (file.name.includes(videoName)) {
          fetchAndLoad(file)
        }
      }
    }

    const tracks = native.tracks(this.selected.hash, this.selected.id).then(async tracklist => {
      for (const track of tracklist) {
        const newtrack = this.track(track.number)
        if (track.header?.startsWith('[Script Info]')) track.type = 'ass'
        track.header ??= defaultHeader
        newtrack.meta = track
      }

      if (!this.set.subtitleLanguage) return // if lang set to none dont autoselect

      const tracks = Object.entries(this._tracks.value)

      if (!tracks.length) return
      if (tracks.length === 1) return await this.selectCaptions(tracks[0]![0])

      const audioLanguage = this.set.audioLanguage

      const selectDesired = async (filteredTracks: typeof tracks) => {
        if (filteredTracks.length === 1) return await this.selectCaptions(filteredTracks[0]![0])

        const [desired] =
          // forced for the curent audio lang
          filteredTracks.find(([_, { meta }]) => {
            return meta.language === audioLanguage && meta.forced
          }) ??
          // non-forced for not the current audio lang
          filteredTracks.find(([_, { meta }]) => {
            return meta.language !== audioLanguage && !meta.forced
          }) ??
          // default
          filteredTracks.find(([_, { meta }]) => meta.default) ??
          filteredTracks[0]!

        return await this.selectCaptions(desired)
      }

      const matchesLast = lastSelectedTrack && tracks.filter(([_, { meta }]) => meta.language === lastSelectedTrack!.language && meta.name === lastSelectedTrack!.name)

      if (matchesLast?.length) {
        if (matchesLast.length === 1) return await this.selectCaptions(matchesLast[0]![0])

        const matchesLastNumber = matchesLast.find(([_, { meta }]) => meta.number === lastSelectedTrack!.number)
        if (matchesLastNumber) return await this.selectCaptions(matchesLastNumber[0])

        return await selectDesired(matchesLast)
      }

      const wantedLanguages = tracks.filter(([_, { meta }]) => (meta.language ?? 'eng') === this.set.subtitleLanguage)
      if (wantedLanguages.length) {
        return await selectDesired(wantedLanguages)
      }

      const englishFallback = tracks.filter(([_, { meta }]) => (meta.language ?? 'eng') === 'eng')
      if (englishFallback.length) {
        return await selectDesired(englishFallback)
      }

      await this.selectCaptions(tracks[0]![0])
    }).catch(console.error)

    native.subtitles(this.selected.hash, this.selected.id, async (subtitle, trackNumber) => {
      await tracks
      const { events, meta } = this.track(trackNumber)
      const key = subtitle.text + subtitle.duration.toString() + subtitle.time.toString()
      if (events.has(key)) return
      const event = this.constructSub(subtitle, meta.type !== 'ass', events.size)
      events.set(key, event)
      if (Number(this.current.value) === trackNumber) await this.renderer?.addEvent?.(event)
    }).catch(console.error)

    native.attachments(this.selected.hash, this.selected.id).then(async attachments => {
      const filtered = attachments.filter(attachment => (fontRx.test(attachment.filename) || attachment.mimetype.toLowerCase().includes('font')) && !this.fonts.includes(attachment.url))
      const urls = filtered.map(a => a.url)
      this.fonts.push(...urls)
      await this.renderer?.addFonts?.(urls)
    }).catch(console.error)
  }

  async handleTransfer (e: { dataTransfer?: DataTransfer | null, clipboardData?: DataTransfer | null } & Event) {
    e.preventDefault()
    const promises = [...(e.dataTransfer ?? e.clipboardData)!.items].map(item => {
      const type = item.type
      return new Promise<File>(resolve => item.kind === 'string' ? item.getAsString(text => resolve(new File([text], 'Subtitle.txt', { type }))) : resolve(item.getAsFile()!))
    })

    for (const file of await Promise.all(promises)) {
      if (subRx.test(file.name)) this.addSingleSubtitleFile(file)
    }
  }

  pickFile () {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = subtitleExtensions.map(ext => '.' + ext).join(',')
    input.multiple = true
    input.addEventListener('change', () => {
      for (const file of input.files ?? []) {
        if (subRx.test(file.name)) this.addSingleSubtitleFile(file)
      }
    })
    input.click()
  }

  async addSingleSubtitleFile (file: File, language?: string) {
    const dot = file.name.lastIndexOf('.')
    // extensionless names, blob: urls and unknown extensions fall through to content sniffing in convertSubText
    const extension = dot === -1 ? '' : file.name.substring(dot + 1).toLowerCase()
    const filename = dot === -1 ? file.name : file.name.slice(0, dot)
    // sub name could contain video name with or without extension, possibly followed by lang, or not.
    const name = (filename.includes(this.selected.name)
      ? filename.replace(this.selected.name, '')
      : filename.replace(this.selected.name.slice(0, this.selected.name.lastIndexOf('.')), '')
    ).replace(/[,._-]/g, ' ').trim()

    // pgs is a bitmap format, there is no text to convert
    const isPGS = await file.slice(0, 2).text() === 'PG'
    const convert: { type: string, header?: string } | undefined = isPGS ? { type: 'pgs' } : Subtitles.convertSubText(await file.text(), extension)
    if (!convert) {
      console.warn('Unrecognized subtitle format', file.name)
      return
    }
    const { header, type } = convert
    // picked after the await, or files that arrive together all get the same number and overwrite each other
    // lets hope there's no more than 1000 subtitle tracks in a file
    const trackNumber = 1000 + Object.keys(this._tracks.value).length
    const newtrack = this.track(trackNumber)
    if (isPGS) newtrack.file = file
    newtrack.meta = { type, header, number: trackNumber, name, language: (header && detectCJKLanguage(header)) ?? language ?? (name || 'eng'), _compressed: false, default: false, forced: false }
    if (this.current.value === -1) await this.selectCaptions(trackNumber)
  }

  track (trackNumber: number | string) {
    const tracks = this._tracks.value

    tracks[trackNumber] ??= {
      events: new Map(),
      // @ts-expect-error initializing with empty object
      meta: {},
      styles: {}
    }

    return tracks[trackNumber]!
  }

  constructSub (subtitle: { text: string, time: number, duration: number}, isNotAss: boolean, subtitleIndex: number) {
    if (!isNotAss) {
      subtitle.text = subtitle.text.replace(/\r?\n/g, '')
      return subtitle
    }
    let text = subtitle.text ?? ''
    // converts VTT or other to SSA
    const matches: string[] | null = text.match(/<[^>]+>/g) // create array of all tags
    if (matches) {
      matches.forEach(match => {
        if (match.includes('</')) { // check if its a closing tag
          text = text.replace(match, match.replace('</', '{\\').replace('>', '0}'))
        } else {
          text = text.replace(match, match.replace('<', '{\\').replace('>', '1}'))
        }
      })
    }
    // replace all html special tags with normal ones
    text = text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\\h').replace(/\r?\n/g, '\\N')

    // "64,0,Default,,0,0,0,,Hello!"

    return { ...subtitle, text: `${subtitleIndex},0,Default,,0,0,0,,${text}` }
  }

  async selectCaptions (trackNumber: number | string) {
    if (this.selectedTrack === trackNumber) return
    this.selectedTrack = trackNumber
    this.current.value = trackNumber

    const track = this._tracks.value[trackNumber]
    const isText = track && track.meta.type !== 'pgs'

    // jassub is slow to start, so text tracks share one
    if (!isText || !(this.renderer instanceof ASS)) {
      this.renderer?.destroy()
      this.renderer = undefined
    }
    if (!track) return

    lastSelectedTrack = track.meta

    const anchor = (this.video ?? this.canvas)!
    this.renderer ??= isText ? new ASS(anchor, this.fonts, this.video, this.frame) : new PGS(anchor, track.file ?? track.meta.url!, this.video)
    this.renderer.timeOffset = this.delay
    await this.renderer.select?.(track)
  }

  setDelay (delay: number) {
    this.delay = delay
    if (this.renderer) this.renderer.timeOffset = delay
  }

  // for the bunny player, renderers follow a video element on their own
  async render (frame: Frame) {
    this.frame = frame
    await this.renderer?.render(frame)
  }

  destroy () {
    this.renderer?.destroy()
    for (const { events } of Object.values(this._tracks.value)) {
      events.clear()
    }
  }

  static convertSubText (text: string, type: string) {
    const srtRx = /(?:\d+\r?\n)?(\S{9,12})\s?-->\s?(\S{9,12})(.*)\r?\n([\s\S]*)$/i
    const srt = (text: string) => {
      const subtitles = []
      const replaced = text.replace(/\r/g, '')
      for (const split of replaced.split(/\r?\n\r?\n/)) {
        const match: string[] | null = split.match(srtRx)
        if (match?.length !== 5) continue
        // timestamps
        match[1] = match[1]!.match(/.*[.,]\d{2}/)![0]
        match[2] = match[2]!.match(/.*[.,]\d{2}/)![0]
        if (match[1].length === 9) {
          match[1] = '0:' + match[1]
        } else {
          if (match[1][0] === '0') {
            match[1] = match[1].substring(1)
          }
        }
        match[1].replace(',', '.')
        if (match[2].length === 9) {
          match[2] = '0:' + match[2]
        } else {
          if (match[2][0] === '0') {
            match[2] = match[2].substring(1)
          }
        }
        match[2].replace(',', '.')
        // create array of all tags
        const matches = match[4]?.match(/<[^>]+>/g)
        if (matches) {
          matches.forEach(matched => {
            if (matched.includes('</')) { // check if its a closing tag
              match[4] = match[4]!.replace(matched, matched.replace('</', '{\\').replace('>', '0}'))
            } else {
              match[4] = match[4]!.replace(matched, matched.replace('<', '{\\').replace('>', '1}'))
            }
          })
        }
        subtitles.push('Dialogue: 0,' + match[1].replace(',', '.') + ',' + match[2].replace(',', '.') + ',Default,,0,0,0,,' + match[4]!.replace(/\r?\n/g, '\\N'))
      }
      return subtitles
    }
    const subRx = /[{[](\d+)[}\]][{[](\d+)[}\]](.+)/i
    const sub = (text: string) => {
      const subtitles = []
      const replaced = text.replace(/\r/g, '')
      let frames = 1000 / Number(replaced.match(subRx)?.[3])
      if (!frames || isNaN(frames)) frames = 41.708
      for (const split of replaced.split('\r?\n')) {
        const match = split.match(subRx)
        if (match) subtitles.push('Dialogue: 0,' + toTS((Number(match[1]) * frames) / 1000, 1) + ',' + toTS((Number(match[2]) * frames) / 1000, 1) + ',Default,,0,0,0,,' + match[3]?.replace('|', '\\N'))
      }
      return subtitles
    }
    if (type === 'ass') {
      return { type: 'ass', header: text }
    } else if (type === 'srt' || type === 'vtt') {
      return { type: 'srt', header: defaultHeader + srt(text).join('\n') }
    } else if (type === 'sub') {
      return { type: 'sub', header: defaultHeader + sub(text).join('\n') }
    } else {
      // subbers have a tendency to not set the extensions at all
      if (text.startsWith('[Script Info]')) return { type: 'ass', header: text }
      if (srtRx.test(text)) return { type: 'srt', header: defaultHeader + srt(text).join('\n') }
      if (subRx.test(text)) return { type: 'sub', header: defaultHeader + sub(text).join('\n') }
    }
  }
}
