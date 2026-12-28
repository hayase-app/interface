<script lang='ts'>
  import Captions from '@lucide/svelte/icons/captions'
  import Cast from '@lucide/svelte/icons/cast'
  import Contrast from '@lucide/svelte/icons/contrast'
  import DecimalsArrowLeft from '@lucide/svelte/icons/decimals-arrow-left'
  import DecimalsArrowRight from '@lucide/svelte/icons/decimals-arrow-right'
  import FastForward from '@lucide/svelte/icons/fast-forward'
  import List from '@lucide/svelte/icons/list'
  import Pause from '@lucide/svelte/icons/pause'
  import PictureInPicture2 from '@lucide/svelte/icons/picture-in-picture-2'
  import Proportions from '@lucide/svelte/icons/proportions'
  import RefreshCcw from '@lucide/svelte/icons/refresh-ccw'
  import Rewind from '@lucide/svelte/icons/rewind'
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw'
  import RotateCw from '@lucide/svelte/icons/rotate-cw'
  import ScreenShare from '@lucide/svelte/icons/screen-share'
  import SkipBack from '@lucide/svelte/icons/skip-back'
  import SkipForward from '@lucide/svelte/icons/skip-forward'
  import Volume1 from '@lucide/svelte/icons/volume-1'
  import VolumeX from '@lucide/svelte/icons/volume-x'
  import { onDestroy, onMount } from 'svelte'
  import { fade } from 'svelte/transition'
  import { persisted } from 'svelte-persisted-store'
  import { toast } from 'svelte-sonner'
  import VideoDeband from 'video-deband'

  import ProgressButton from '../button/progress-button.svelte'

  import Animations, { playAnimation } from './animations.svelte'
  import { activeDisplay, displays } from './castplayer.svelte'
  import Chapters, { findChapter, getChapterTitle, type Chapter } from './chapters'
  import DownloadStats from './downloadstats.svelte'
  import EpisodesModal from './episodesmodal.svelte'
  import { condition, loadWithDefaults } from './keybinds.svelte'
  import Options from './options.svelte'
  import PictureInPicture from './pip'
  import Seekbar from './seekbar.svelte'
  import StatsForNerds from './statsfornerds.svelte'
  import Subs from './subtitles'
  import Thumbnailer from './thumbnailer'
  import { screenshot, type MediaInfo } from './util'
  import Volume from './volume.svelte'

  import type { ResolvedFile } from './resolver'
  import type { TorrentFile } from 'native'
  import type { SvelteMediaTimeRange } from 'svelte/elements'

  import { page } from '#lib/app-state'
  import PictureInPictureOff from '#lib/components/icons/PictureInPicture.svelte'
  import PictureInPictureExit from '#lib/components/icons/PictureInPictureExit.svelte'
  import Play from '#lib/components/icons/Play.svelte'
  import Subtitles from '#lib/components/icons/Subtitles.svelte'
  import Volume2 from '#lib/components/icons/Volume2.svelte'
  import { Maximize, Messages, Minimize } from '#lib/components/icons/animated'
  import { Button, iconSizes } from '#lib/components/ui/button'
  import { W2GChatPanel } from '#lib/components/ui/chat'
  import { authAggregator } from '#lib/modules/auth'
  import { isPlaying } from '#lib/modules/idle'
  import native from '#lib/modules/native'
  import { click, customDoubleClick, inInputEl, inputType, keywrap } from '#lib/modules/navigate'
  import { settings, SUPPORTS } from '#lib/modules/settings'
  import { server } from '#lib/modules/torrent'
  import { w2globby } from '#lib/modules/w2g/lobby'
  import { getAnimeProgress, setAnimeProgress } from '#lib/modules/watchProgress'
  import { toTS, scaleBlurFade, cn } from '#lib/utils'
  import { dev } from '$app/env'
  import { goto, onNavigate } from '$app/navigation'

  export let mediaInfo: MediaInfo
  export let otherFiles: TorrentFile[]
  export let videoFiles: ResolvedFile[]
  export let selectFile: (file: ResolvedFile) => void
  export let prev: (() => void) | undefined = undefined
  export let next: (() => void) | undefined = undefined

  server._addNZBs(mediaInfo.file.hash, mediaInfo.media, mediaInfo.episode, mediaInfo.file.name)
  server._addHTTPWebSeeds(mediaInfo.file.hash, mediaInfo.media, mediaInfo.episode, { name: mediaInfo.file.name, index: mediaInfo.file.id })

  // state
  let seeking = false
  let ended = false
  let paused = true
  let pointerMoving = false
  let fastForwarding = false
  // const cast = false

  // bindings
  // values
  let videoHeight = 0
  let videoWidth = 0
  let currentTime = 0
  let seekPercent = 0
  let duration = 1
  let chatOpen = false
  const playbackRateStore = persisted('playbackRate', 1, {
    serializer: {
      stringify: (value) => value.toString(),
      parse: (value) => Math.min(16, Math.max(0.1, parseFloat(value)))
    }
  })
  $: playbackRate = fastForwarding ? 2 : $playbackRateStore
  let buffered: SvelteMediaTimeRange[] = []
  let subtitleDelay = 0
  $: buffer = Math.max(...buffered.map(({ end }) => end))
  let readyState = 0
  $: safeduration = isFinite(duration) ? duration : currentTime
  const volume = persisted('volume', 1)
  $: exponentialVolume = SUPPORTS.isMobile ? 1 : $volume ** 3
  let muted = false

  const timeFormat = persisted('timeFormat', 'positive')

  // elements
  let fullscreenElement: HTMLElement | null = null
  let video: Pick<HTMLVideoElement, 'currentTime' | 'play' | 'pause' | 'audioTracks' | 'videoTracks' | 'requestVideoFrameCallback' | 'cancelVideoFrameCallback' |'clientWidth' | 'clientHeight' | 'getVideoPlaybackQuality' | 'playbackRate' | 'defaultPlaybackRate' | 'load' |'src'>
  $: if (video) video.defaultPlaybackRate = $playbackRateStore
  let wrapper: HTMLDivElement

  let canvasSource: CanvasImageSource
  function setSource (video: HTMLVideoElement) {
    canvasSource = video
    thumbnailer.setVideo(video)
    subtitles = new Subs(video, otherFiles, mediaInfo)

    return {
      destroy () {
        thumbnailer.destroy()
        subtitles?.destroy()
      }
    }
  }

  let useMediaBunnyPlayback = $settings.playerCustom || dev

  let subtitles: Subs | undefined
  let deband: VideoDeband | undefined

  const pip = new PictureInPicture()

  function setPipVideo (video: HTMLVideoElement, { subtitles, deband }: { subtitles?: Subs, deband?: VideoDeband }) {
    pip._setElements(video, subtitles, deband)
    return {
      update ({ subtitles, deband }: { subtitles?: Subs, deband?: VideoDeband }) {
        pip._setElements(video, subtitles, deband)
      },
      destroy () {
        pip.destroy()
      }
    }
  }
  const pipElementStore = pip.element
  $: pictureInPictureElement = $pipElementStore

  const thumbnailer = new Thumbnailer(useMediaBunnyPlayback ? '' : mediaInfo.file.url)

  function handleMediaBunnyFallback ({ detail }: CustomEvent<Error>) {
    useMediaBunnyPlayback = false
    toast.error('Mobile playback setup failed', {
      description: detail.message || 'Falling back to native playback for this file.', duration: 15_000
    })
  }

  $: subtitles?.setDelay(Number(subtitleDelay))

  $: $isPlaying = !paused

  $: buffering = readyState < 3 && !paused
  $: immersed = (!buffering && !paused && !ended && !pictureInPictureElement && !pointerMoving) || fastForwarding
  $: isMiniplayer = $page.route.id !== '/app/player'

  let pointerMoveTimeout = 0
  function resetMove (time = 300) {
    clearTimeout(pointerMoveTimeout)
    pointerMoving = true
    pointerMoveTimeout = setTimeout(() => {
      pointerMoveTimeout = 0
      pointerMoving = false
    }, time)
  }

  // functions
  function playPause () {
    playAnimation(paused ? 'play' : 'pause')
    return paused ? Promise.allSettled([video.play(), pip.element.value?.play()]) : [video.pause(), pip.element.value?.pause()]
  }
  function mobilePlayPause () {
    if (!SUPPORTS.isMobile) return playPause()
    return resetMove(immersed ? 2000 : 0)
  }
  async function fullscreen () {
    const target = document.getElementById('episodeListTarget')!
    if (SUPPORTS.isAndroid) target.classList.remove('custom-fullscreen')
    try {
      return fullscreenElement ? await document.exitFullscreen() : await target.requestFullscreen({ navigationUI: 'hide' })
    } catch (err) {
      console.error(err)
      // hacky workaround for android permission system
      if (SUPPORTS.isAndroid && !fullscreenElement) target.classList.add('custom-fullscreen')
    }
  }
  // $: if (fullscreenElement) screen.orientation.lock?.('landscape').catch(() => {})
  $: fullscreenElement ? screen.orientation.lock?.('landscape') : screen.orientation.unlock?.()

  // return the promises for cleaner UI transitions while navigating
  onNavigate(({ to, from }) => {
    if (to?.route.id === from?.route.id && to?.route.id === '/app/player') return
    if (SUPPORTS.isAndroid) document.getElementById('episodeListTarget')!.classList.remove('custom-fullscreen')
    if (to?.route.id === '/app/player') {
      // force fullscreen on mobile
      if (SUPPORTS.isMobile && !SUPPORTS.isIPad) return fullscreen()
    } else if (fullscreenElement) {
      // exit fullscreen when navigating away from player
      return fullscreen()
    }
  })

  onMount(() => {
    if (SUPPORTS.isMobile && !SUPPORTS.isIPad && !fullscreenElement && !isMiniplayer) fullscreen()
  })

  // exiting fullscreen on mobile navigates back since its a "back" gesture
  function checkMobileFullscreen () {
    if (!document.fullscreenElement && SUPPORTS.isAndroid && !isMiniplayer) history.back()
  }

  function checkAudio () {
    if (video.audioTracks) {
      if (!video.audioTracks.length) {
        toast.error('Audio Codec Unsupported', {
          description: "This torrent's audio codec is not supported, try a different release by disabling Autoplay Torrents in Torrent settings. You can also use external players like MPV.",
          duration: 15_000
        })
      } else if (video.audioTracks.length > 1) {
        const preferredTrack = [...video.audioTracks].find(({ language }) => language === $settings.audioLanguage)
        if (preferredTrack) return selectAudio(preferredTrack.id)

        const japaneseTrack = [...video.audioTracks].find(({ language }) => language === 'jpn')
        if (japaneseTrack) return selectAudio(japaneseTrack.id)
      }
    } else {
      video.requestVideoFrameCallback(() => {
        // using capturestream.getAudioTracks() could work too
        if ('webkitAudioDecodedByteCount' in video && video.webkitAudioDecodedByteCount === 0) {
          toast.error('Audio Codec Unsupported', {
            description: "This torrent's audio codec is not supported, try a different release by disabling Autoplay Torrents in Torrent settings. You can also use external players like MPV.",
            duration: 15_000
          })
        }
      })
    }
  }
  function changeVolume (delta: number) {
    playAnimation(delta > 0 ? 'volumeup' : 'volumedown')
    $volume = Math.min(1, Math.max(0, $volume + delta))
  }
  function selectAudio (id: string) {
    if (id) {
      for (const track of video.audioTracks ?? []) {
        track.enabled = track.id === id
        if (track.id === id) playAnimation(track.label)
      }

      if (useMediaBunnyPlayback) return
      seek(-0.2) // stupid fix because video freezes up when chaging tracks
    }
  }
  function selectVideo (id: string) {
    if (id) {
      for (const track of video.videoTracks ?? []) {
        track.selected = track.id === id
        if (track.id === id) playAnimation(track.label)
      }
    }
  }
  function seek (time: number) {
    seekTo(currentTime + time)
  }
  function seekTo (time: number) {
    if (!Number.isFinite(time)) return
    const oldTime = currentTime
    currentTime = time
    // WARN: this causes all subscriptions to video to re-run!!!
    if (video) video.currentTime = currentTime
    playAnimation(time > oldTime ? 'seekforw' : 'seekback')
  }
  let wasPaused = false
  function startSeek () {
    wasPaused = paused
    if (!paused) video.pause()
  }

  function finishSeek () {
    seekTo(seekPercent * safeduration / 100)
    if (!wasPaused) video.play()
  }

  const chaptersHandler = new Chapters(mediaInfo)
  const chapters = chaptersHandler.chapters

  $: chaptersHandler.loadChapters(safeduration)

  function createDeband (video: HTMLVideoElement, playerDeband: boolean) {
    const create = () => {
      if (deband) return
      try {
        deband = new VideoDeband(video, { alpha: false, powerPreference: 'high-performance' })
        deband.canvas.classList.add('deband-canvas', 'w-full', 'h-full', 'pointer-events-none', 'object-contain')
        video.before(deband.canvas)
      } catch (e) {
        console.error('Failed to create video deband:', e)
        destroy()
      }
    }

    const destroy = () => {
      deband?.destroy()
      deband = undefined
    }

    if (playerDeband) create()

    return {
      destroy,
      update: (playerDeband: boolean) => {
        if (playerDeband) {
          create()
        } else {
          destroy()
        }
      }
    }
  }

  let completed = false
  async function checkCompletion () {
    if (!completed && $settings.playerAutocomplete) {
      const fromend = Math.max(180, safeduration / 10)
      if (safeduration && currentTime && readyState && safeduration - fromend < currentTime) {
        authAggregator.watch(mediaInfo.media, mediaInfo.episode)
        completed = true
      }
    }
  }

  // other
  $: if (ended && $settings.playerAutoplay && !isMiniplayer && (!$w2globby || Object.keys($w2globby.peers.value).length > 1)) next?.()

  function handleVisibility (visibility: DocumentVisibilityState) {
    if (!ended && $settings.playerPause && !pictureInPictureElement) {
      if (visibility === 'hidden') {
        visibilityPaused = paused
        if (!paused) playPause()
      } else {
        if (!visibilityPaused && paused) playPause()
      }
    }
  }
  let visibilityPaused = true
  let visibilityState: DocumentVisibilityState
  $: handleVisibility(visibilityState)

  function autoPlay () {
    if (!isMiniplayer) video.play()
  }

  const interval = setInterval(() => {
    video.load()
  }, 10_000)

  onDestroy(() => clearInterval(interval))

  $: if (readyState > 0) clearInterval(interval)

  let currentSkippable: Chapter | undefined
  function checkSkippableChapters () {
    const current = findChapter(currentTime, $chapters)
    const wasSkippable = currentSkippable?.autoskippable
    if (current) {
      currentSkippable = current.skippable ? current : undefined
      if ($settings.playerSkip && current.autoskippable && !wasSkippable && (!$w2globby || Object.keys($w2globby.peers.value).length > 1)) animating = true
    }
  }

  function stopAnimation () {
    animating = false
  }

  let animating = false

  function skip () {
    const current = findChapter(currentTime, $chapters)
    if (current) {
      if (!current.skippable && (current.end - current.start) > 100) {
        seekTo(currentTime + 85)
      } else {
        const endtime = current.end + 0.5
        seekTo(endtime)
        currentSkippable = undefined
      }
    } else if (currentTime < 10) {
      seekTo(90)
    } else if (safeduration - currentTime < 90) {
      seekTo(safeduration)
    } else {
      seekTo(currentTime + 85)
    }
  }

  function cast () {
    if ($displays[0]?.host === 'PresentationRequest') {
      $activeDisplay = $displays[0]
    } else {
      openPath(['cast'])
    }
  }

  let showStats = false

  $: seekIndex = Math.max(0, Math.floor(seekPercent * safeduration / 100 / thumbnailer.interval))

  let lastThumbnail: string | undefined

  async function getThumbnail (index: number) {
    const src = await thumbnailer.getThumbnail(index)
    if (src) lastThumbnail = src
    return src
  }

  $: playbackIndex = Math.max(0, Math.floor(currentTime / thumbnailer.interval))

  $: if (readyState > 1 && !seekIndex && canvasSource) thumbnailer._paintThumbnail(canvasSource, playbackIndex, videoWidth, videoHeight)

  $: native.setMediaSession(mediaInfo.session, mediaInfo.media.id, safeduration)
  $: native.setPositionState({ duration: safeduration, position: Math.min(Math.max(0, currentTime), safeduration), playbackRate }, readyState === 0 ? 'none' : paused ? 'paused' : 'playing')
  $: native.setPlayBackState(readyState === 0 ? 'none' : paused ? 'paused' : 'playing')
  native.setActionHandler('play', playPause)
  native.setActionHandler('pause', playPause)
  native.setActionHandler('seekto', ({ seekTime }) => seekTo(seekTime ?? 0))
  native.setActionHandler('seekbackward', () => seek(-Number($settings.playerSeek)))
  native.setActionHandler('seekforward', () => seek(Number($settings.playerSeek)))
  native.setActionHandler('previoustrack', () => prev?.())
  native.setActionHandler('nexttrack', () => next?.())
  try {
    // about://flags/#auto-picture-in-picture-for-video-playback
    native.setActionHandler('enterpictureinpicture', () => {
      if (SUPPORTS.isMobile) {
        goto('/#/app/player')
        // @ts-expect-error mobile plugin, I hate this.
        return globalThis.PictureInPicture.enter(videoWidth, videoHeight, _ => _, console.error)
      } else {
        pip.pip(true)
      }
    })
  } catch (e) {}

  let openPath: (path: string[]) => Promise<void>
  let open = false

  function openSettings () {
    if ($inputType !== 'mouse' || open) return
    open = true
  }

  function cycleSubtitles (e: KeyboardEvent | MouseEvent) {
    if (!subtitles) return
    const entries = Object.entries(subtitles._tracks.value)
    if (!entries.length) return
    const offset = e.shiftKey ? -1 : 1
    const index = entries.findIndex(([index]) => index === String(subtitles!.current.value)) + offset
    const [id, info] = entries.at(index) ?? [-1, { meta: { name: 'Off', language: 'Eng' } }]
    playAnimation(info.meta.name ?? info.meta.language ?? 'Eng')
    subtitles.selectCaptions(id)
  }

  function seekBarKey (event: KeyboardEvent) {
    if (['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault()
      event.stopImmediatePropagation()
      event.stopPropagation()
    }

    switch (event.key) {
      case 'ArrowLeft':
        seek(-Number($settings.playerSeek))
        break
      case 'ArrowRight':
        seek(Number($settings.playerSeek))
        break
      case 'Enter':
        playPause()
        break
    }
  }
  function ss () {
    deband?.render()
    screenshot(deband?.canvas ?? canvasSource, videoWidth, videoHeight, subtitles)
  }
  let fitWidth = false
  loadWithDefaults({
    KeyX: {
      fn: ss,
      id: 'screenshot_monitor',
      icon: ScreenShare,
      type: 'icon',
      desc: 'Save Screenshot to Clipboard'
    },
    KeyI: {
      fn: () => { showStats = !showStats },
      icon: List,
      id: 'list',
      type: 'icon',
      desc: 'Toggle Stats'
    },
    Space: {
      fn: (e) => {
        if ('repeat' in e && e.repeat) return
        playPause()
      },
      id: 'play_arrow',
      icon: Play,
      type: 'icon',
      desc: 'Play/Pause'
    },
    KeyN: {
      fn: () => next?.(),
      id: 'skip_next',
      icon: SkipForward,
      type: 'icon',
      desc: 'Next Episode'
    },
    KeyB: {
      fn: () => prev?.(),
      id: 'skip_previous',
      icon: SkipBack,
      type: 'icon',
      desc: 'Previous Episode'
    },
    KeyA: {
      fn: () => {
        $settings.playerDeband = !$settings.playerDeband
      },
      id: 'deblur',
      icon: Contrast,
      type: 'icon',
      desc: 'Toggle Video Debanding'
    },
    KeyM: {
      fn: () => (muted = !muted),
      id: 'volume_off',
      icon: VolumeX,
      type: 'icon',
      desc: 'Toggle Mute'
    },
    KeyP: {
      fn: () => pip.pip(),
      id: 'picture_in_picture',
      icon: PictureInPicture2,
      type: 'icon',
      desc: 'Toggle Picture in Picture'
    },
    KeyF: {
      fn: () => fullscreen(),
      id: 'fullscreen',
      icon: Maximize,
      type: 'icon',
      desc: 'Toggle Fullscreen'
    },
    KeyS: {
      fn: () => skip(),
      id: '+90',
      desc: 'Skip Intro/90s'
    },
    KeyW: {
      fn: () => { fitWidth = !fitWidth },
      id: 'fit_width',
      icon: Proportions,
      type: 'icon',
      desc: 'Toggle Video Cover'
    },
    KeyD: {
      fn: () => cast(),
      id: 'cast',
      icon: Cast,
      type: 'icon',
      desc: 'Cast'
    },
    KeyC: {
      fn: (e) => cycleSubtitles(e),
      id: 'subtitles',
      icon: Captions,
      type: 'icon',
      desc: 'Cycle Subtitles'
    },
    ArrowLeft: {
      fn: (e) => {
        if ($inputType === 'dpad') return
        e.preventDefault()
        e.stopImmediatePropagation()
        e.stopPropagation()
        seek(-Number($settings.playerSeek))
      },
      id: 'fast_rewind',
      icon: Rewind,
      type: 'icon',
      desc: 'Rewind'
    },
    ArrowRight: {
      fn: (e) => {
        if ($inputType === 'dpad') return
        e.preventDefault()
        e.stopImmediatePropagation()
        e.stopPropagation()
        seek(Number($settings.playerSeek))
      },
      id: 'fast_forward',
      icon: FastForward,
      type: 'icon',
      desc: 'Seek'
    },
    ArrowUp: {
      fn: (e) => {
        if ($inputType === 'dpad') return
        e.preventDefault()
        e.stopImmediatePropagation()
        e.stopPropagation()
        changeVolume(0.05)
      },
      id: 'volume_up',
      icon: Volume2,
      type: 'icon',
      desc: 'Volume Up'
    },
    ArrowDown: {
      fn: (e) => {
        if ($inputType === 'dpad') return
        e.preventDefault()
        e.stopImmediatePropagation()
        e.stopPropagation()
        changeVolume(-0.05)
      },
      id: 'volume_down',
      icon: Volume1,
      type: 'icon',
      desc: 'Volume Down'
    },
    BracketLeft: {
      fn: () => { $playbackRateStore = Math.min(16, Math.max(0.1, $playbackRateStore - 0.1)) },
      id: 'history',
      icon: RotateCcw,
      type: 'icon',
      desc: 'Decrease Playback Rate'
    },
    BracketRight: {
      fn: () => { $playbackRateStore = Math.min(16, Math.max(0.1, $playbackRateStore + 0.1)) },
      id: 'update',
      icon: RotateCw,
      type: 'icon',
      desc: 'Increase Playback Rate'
    },
    Backslash: {
      fn: () => { $playbackRateStore = 1 },
      icon: RefreshCcw,
      id: 'schedule',
      type: 'icon',
      desc: 'Reset Playback Rate'
    },
    Semicolon: {
      fn: () => { subtitleDelay -= 0.1 },
      icon: DecimalsArrowLeft,
      type: 'icon',
      id: 'subtitle_delay_minus',
      desc: 'Decrease Subtitle Delay'
    },
    Quote: {
      fn: () => { subtitleDelay += 0.1 },
      icon: DecimalsArrowRight,
      type: 'icon',
      id: 'subtitle_delay_plus',
      desc: 'Increase Subtitle Delay'
    }
  })

  // modals and menus can show inputs over the player, typing in them must not control it
  $condition = () => !isMiniplayer && !inInputEl(document.activeElement)

  // navigate would switch to dpad mode, in which the arrow keys no longer seek
  function keepArrowsInInput (e: KeyboardEvent) {
    if (isMiniplayer || $inputType === 'dpad' || !/^Arrow/.test(e.key)) return
    if (inInputEl(e.target as HTMLElement)) e.stopPropagation()
  }

  function holdToFF (element: HTMLElement, type: 'key' | 'pointer') {
    const ctrl = new AbortController()
    let timeout = 0
    let wasPaused = paused
    const startFF = () => {
      clearTimeout(timeout)
      wasPaused = paused
      timeout = setTimeout(() => {
        if (fastForwarding) return
        paused = false
        fastForwarding = true
      }, 1000)
    }
    const endFF = () => {
      clearTimeout(timeout)
      if (!fastForwarding) return
      fastForwarding = false
      paused = wasPaused
    }
    element.addEventListener(type + 'down' as 'keydown' | 'pointerdown', event => {
      if (isMiniplayer) return
      if ('code' in event && (event.code !== 'Space' || inInputEl(event.target as HTMLElement))) return
      if ('button' in event && event.button !== 0) return
      if ('repeat' in event && event.repeat) return
      if ('pointerId' in event) {
        element.setPointerCapture(event.pointerId)
      }
      startFF()
    }, { signal: ctrl.signal, capture: type === 'key' })
    element.addEventListener(type + 'up' as 'keyup' | 'pointerup', event => {
      if (isMiniplayer) return
      if ('code' in event && event.code === 'Space') return endFF()
      if ('pointerId' in event) element.releasePointerCapture(event.pointerId)
      if ('pointerType' in event && event.pointerType !== 'mouse') endFF()
    }, ctrl)
    element.addEventListener('click', e => {
      if (isMiniplayer) return
      if (fastForwarding) e.stopImmediatePropagation()
      endFF()
    }, ctrl)

    if (type === 'pointer') {
      element.addEventListener('pointercancel', event => {
        if ('pointerId' in event) element.releasePointerCapture(event.pointerId)
        endFF()
      }, ctrl)
    }

    return {
      destroy: () => {
        ctrl.abort()
        endFF()
      }
    }
  }

  function updateState (state: { paused: boolean, time: number }) {
    currentTime = state.time
    paused = state.paused
  }

  $: $w2globby?.playerStateChanged({ paused, time: Math.floor(currentTime) })
  $: $w2globby?.on('player', updateState)

  function loadAnimeProgress () {
    if (!mediaInfo.media.id || !mediaInfo.episode) return

    const animeProgress = getAnimeProgress(mediaInfo.media.id)
    // eslint-disable-next-line @typescript-eslint/prefer-optional-chain
    if (!animeProgress || animeProgress.episode !== mediaInfo.episode) return

    currentTime = Math.max(animeProgress.currentTime - 5, 0)
  }

  function saveAnimeProgress () {
    if (!mediaInfo.media.id || !mediaInfo.episode) return

    if (buffering || paused) return

    setAnimeProgress(mediaInfo.media.id, { episode: mediaInfo.episode, currentTime, safeduration })
  }
  const saveProgressLoop = setInterval(saveAnimeProgress, 10000)
  onDestroy(() => clearInterval(saveProgressLoop))

  function handleWheel ({ shiftKey, deltaY }: WheelEvent) {
    const sign = Math.sign(deltaY)
    if (shiftKey) {
      seek(Number($settings.playerSeek) * sign * -1)
    } else {
      changeVolume(-0.05 * sign)
    }
  }

  function toggleTimeFormat () {
    $timeFormat = $timeFormat === 'negative' ? 'positive' : 'negative'
  }

  let clientWidth = 0
  let clientHeight = 0
</script>

<svelte:document bind:fullscreenElement bind:visibilityState use:holdToFF={'key'} on:keydown={keepArrowsInInput} on:fullscreenchange={checkMobileFullscreen} />
<svelte:window on:keydown|capture={stopAnimation} />

<div class='size-full relative content-center bg-background overflow-clip text-left touch-none'
  class:fitWidth class:seeking class:pip={pictureInPictureElement} class:aspect-video={isMiniplayer && readyState === 0} bind:this={wrapper}
  on:navigate={() => resetMove(2000)}
  on:wheel={handleWheel}
  on:focusin={stopAnimation}
  on:pointerenter={stopAnimation}
  on:pointermove={stopAnimation}
  on:dragover|preventDefault
  on:paste={e => subtitles?.handleTransfer(e)}
  on:drop={e => subtitles?.handleTransfer(e)}
>
  {#if useMediaBunnyPlayback}
    {#await import('./bunny/bunny.svelte') then BunnyVideo}
      <BunnyVideo.default
        src={mediaInfo.file.url}
        {immersed}
        {isMiniplayer}
        {fitWidth}
        {holdToFF}
        {otherFiles}
        {pip}
        current={mediaInfo}
        bind:this={video}
        bind:canvasSource
        bind:videoHeight
        bind:videoWidth
        bind:currentTime
        bind:duration
        bind:ended
        bind:paused
        bind:muted
        bind:readyState
        bind:buffered
        bind:clientWidth
        bind:clientHeight
        bind:subtitles
        bind:playbackRate
        bind:volume={exponentialVolume}
        on:fallback={handleMediaBunnyFallback}
        on:click={mobilePlayPause}
        on:dblclick={fullscreen}
        on:loadeddata={checkAudio}
        on:loadedmetadata={loadAnimeProgress}
        on:timeupdate={checkSkippableChapters}
        on:timeupdate={checkCompletion}
        on:loadedmetadata={autoPlay}
        on:pointermove={() => resetMove()}
        on:contextmenu={openSettings}
        class={cn('size-full touch-none object-contain min-h-40',
          immersed && 'cursor-none',
          isMiniplayer && 'cursor-pointer',
          fitWidth && 'object-cover'
        )}
      />
    {/await}
  {:else}
    <video class='size-full touch-none' preload='metadata' class:cursor-none={immersed} class:cursor-pointer={isMiniplayer} class:object-cover={fitWidth} class:opacity-0={$settings.playerDeband || seeking || pictureInPictureElement} class:absolute={$settings.playerDeband} class:top-0={$settings.playerDeband}
      use:setSource
      use:setPipVideo={{ subtitles, deband }}
      use:createDeband={$settings.playerDeband}
      use:holdToFF={'pointer'}
      crossorigin='anonymous'
      src={mediaInfo.file.url}
      bind:videoHeight
      bind:videoWidth
      bind:currentTime
      bind:duration
      bind:ended
      bind:paused
      bind:muted
      bind:readyState
      bind:buffered
      bind:playbackRate
      bind:volume={exponentialVolume}
      bind:this={video}
      use:customDoubleClick={{ single: mobilePlayPause, double: fullscreen, condition: !isMiniplayer }}
      on:loadeddata={checkAudio}
      on:loadedmetadata={loadAnimeProgress}
      on:timeupdate={checkSkippableChapters}
      on:timeupdate={checkCompletion}
      on:loadedmetadata={autoPlay}
      on:pointermove={() => resetMove()}
      on:contextmenu={openSettings}
    />
  {/if}
  {#if !isMiniplayer}
    <div class='absolute size-full flex items-center justify-center top-0 pointer-events-none'>
      <DownloadStats {immersed} />
      {#if seeking}
        {#await getThumbnail(seekIndex)}
          {#if lastThumbnail}
            <img src={lastThumbnail} alt='thumbnail' class='size-full bg-background absolute top-0 right-0 object-contain brightness-[0.6]' loading='lazy' decoding='async' class:!object-cover={fitWidth} />
            <div class='size-full absolute top-0 right-0 overflow-hidden'>
              <div class='size-full bg-gradient-to-r from-transparent via-white/[0.06] to-transparent animate-[shine_1.6s_ease-in-out_infinite]' />
            </div>
          {/if}
        {:then src}
          {#if src}
            <img {src} alt='thumbnail' class='size-full bg-background absolute top-0 right-0 object-contain' loading='lazy' decoding='async' class:!object-cover={fitWidth} />
          {/if}
        {/await}
      {/if}
      {#if showStats}
        <StatsForNerds {subtitleDelay} {currentTime} {safeduration} {readyState} volume={$volume} {video} {buffered} {videoWidth} {videoHeight} close={() => { showStats = false }} />
      {/if}
      {#if $settings.minimalPlayerUI || (SUPPORTS.isMobile && !SUPPORTS.isAndroidTV)}
        <Options {wrapper} bind:open bind:openPath {video} {seekTo} screenshot={ss} {selectAudio} {selectVideo} {fullscreen} chapters={$chapters} {subtitles} {videoFiles} {selectFile} {pip} bind:playbackRate={$playbackRateStore} bind:subtitleDelay
          class='inline-flex p-3 size-12 absolute z-[1] top-4 right-4 bg-background/20 pointer-events-auto transition-opacity desktop:select:opacity-100 {immersed && 'opacity-0'} {!pointerMoveTimeout && 'delay-150'}' />
      {/if}
      {#if fastForwarding}
        <div class='absolute top-10 font-bold text-sm animate-[fade-in_.4s_ease] flex items-center leading-none bg-background/60 px-4 py-2 rounded-2xl'>x2 <FastForward class='ml-2' size='12' fill='currentColor' /></div>
      {/if}
      {#if !SUPPORTS.isAndroidTV}
        <div class='mobile:flex hidden gap-10 absolute items-center transition-opacity z-[0]' class:opacity-0={immersed || seeking} class:delay-150={!pointerMoveTimeout}>
          <Button class='p-3 size-10 pointer-events-auto rounded-[50%] bg-background/20' variant='ghost' disabled={!prev} on:click={() => prev?.()}>
            <SkipBack fill='currentColor' strokeWidth='1' />
          </Button>
          <Button class={cn('p-2.5 size-12 pointer-events-auto rounded-[50%] bg-background/20', buffering && 'opacity-10')} variant='ghost' on:click={playPause}>
            {#if paused}
              <Play fill='currentColor' class='p-0.5' />
            {:else}
              <Pause fill='currentColor' strokeWidth='1' />
            {/if}
          </Button>
          <Button class='p-3 size-10 pointer-events-auto rounded-[50%] bg-background/20' variant='ghost' disabled={!next} on:click={() => next?.()}>
            <SkipForward fill='currentColor' strokeWidth='1' />
          </Button>
        </div>
        <div class='size-full mobile:flex hidden justify-between absolute'>
          <div class='h-full w-1/4 pointer-events-auto' use:holdToFF={'pointer'} use:customDoubleClick={{ double: () => seek(-Number($settings.playerSeek)), single: mobilePlayPause }} />
          <div class='h-full w-1/4 pointer-events-auto' use:holdToFF={'pointer'} use:customDoubleClick={{ double: () => seek(Number($settings.playerSeek)), single: mobilePlayPause }} />
        </div>
      {/if}
      {#if buffering}
        <div in:fade={{ duration: 200, delay: 500 }} out:fade={{ duration: 200 }}>
          <div class='border-[3px] rounded-[50%] w-10 h-10 drop-shadow-lg border-transparent border-t-foreground animate-spin' />
        </div>
      {/if}
      <Animations />
    </div>
    {#if currentSkippable}
      <ProgressButton onclick={skip} bind:animating size='default' duration={3000} class={cn('px-7 font-bold absolute bottom-40 right-10 transition-opacity', !pointerMoveTimeout && 'delay-150', immersed && !animating && 'opacity-0')}>
        Skip {currentSkippable.skiptype ?? ''}
      </ProgressButton>
    {/if}
    <div class='absolute w-full bottom-0 flex flex-col gradient px-6 py-3 transition-opacity desktop:select:opacity-100' class:opacity-0={immersed} class:delay-150={!pointerMoveTimeout}>
      <div class='flex items-end gap-1'>
        <div class='flex flex-col gap-2 text-left cursor-pointer'>
          <EpisodesModal portal={wrapper} {mediaInfo} />
        </div>
        <div class='flex flex-col gap-2 grow-0 items-end self-end text-shadow-lg ml-auto'>
          <div class='text-[rgba(217,217,217,0.6)] text-sm leading-none font-light line-clamp-1 capitalize'>{getChapterTitle(seeking ? seekPercent * safeduration / 100 : currentTime, $chapters) || ''}</div>
          <div class='ml-auto self-end text-sm leading-none font-light text-nowrap' use:click={toggleTimeFormat}>
            {#if $timeFormat === 'positive'}
              {toTS(seeking ? seekPercent * safeduration / 100 : currentTime)} / {toTS(safeduration)}
            {:else}
              -{toTS(safeduration - (seeking ? seekPercent * safeduration / 100 : currentTime))} / {toTS(safeduration)}
            {/if}
          </div>
        </div>
      </div>
      <Seekbar {duration} {currentTime} buffer={buffer / duration * 100} chapters={$chapters} bind:seeking bind:seek={seekPercent} on:seeked={finishSeek} on:seeking={startSeek} {thumbnailer} on:keydown={seekBarKey} on:dblclick={fullscreen} />
      {#if !$settings.minimalPlayerUI && (!SUPPORTS.isAndroid || SUPPORTS.isAndroidTV) && !SUPPORTS.isIOS}
        <div class='justify-between gap-2 flex'>
          <div class='flex text-foreground gap-2'>
            <Button class='p-3 size-12 relative shrink-0' variant='ghost' on:click={playPause} on:keydown={keywrap(playPause)}>
              {#if paused}
                <div transition:scaleBlurFade class='absolute'>
                  <Play size='24px' fill='currentColor' class='p-0.5' />
                </div>
              {:else}
                <div transition:scaleBlurFade class='absolute'>
                  <Pause size='24px' fill='currentColor' strokeWidth='1' />
                </div>
              {/if}
            </Button>
            {#if prev}
              <Button class='p-3 size-12' variant='ghost' on:click={prev} on:keydown={keywrap(prev)}>
                <SkipBack size='24px' fill='currentColor' strokeWidth='1' />
              </Button>
            {/if}
            {#if next}
              <Button class='p-3 size-12' variant='ghost' on:click={next} on:keydown={keywrap(next)}>
                <SkipForward size='24px' fill='currentColor' strokeWidth='1' />
              </Button>
            {/if}
            <Volume bind:volume={$volume} bind:muted />
          </div>
          <div class='flex gap-2'>
            {#if playbackRate !== 1 && playbackRate}
              <Button class='p-3 size-12 hidden sm:flex leading-none text-base font-bold' variant='ghost' on:click={() => openPath(['rate'])} on:keydown={keywrap(() => openPath(['rate']))}>
                x{playbackRate?.toFixed(1)}
              </Button>
            {/if}
            <Options {fullscreen} {wrapper} screenshot={ss} {seekTo} bind:open bind:openPath {video} {selectAudio} {selectVideo} chapters={$chapters} {subtitles} {videoFiles} {selectFile} {pip} bind:playbackRate={$playbackRateStore} bind:subtitleDelay />
            {#if $w2globby}
              <Button class='p-3 size-12 relative shrink-0 animated-icon' variant='ghost' on:click={() => { chatOpen = !chatOpen }} on:keydown={keywrap(() => { chatOpen = !chatOpen })}>
                <Messages size={24} />
              </Button>
            {/if}
            {#if subtitles}
              <Button class='p-3 size-12' variant='ghost' on:click={() => openPath(['subs'])} on:keydown={keywrap(() => openPath(['subs']))}>
                <Subtitles size='24px' fill='currentColor' strokeWidth='0' />
              </Button>
            {/if}
            <Button class='p-3 size-12 relative shrink-0' variant='ghost' on:click={() => pip.pip()} on:keydown={keywrap(() => pip.pip())}>
              {#if pictureInPictureElement}
                <div transition:scaleBlurFade class='absolute'>
                  <PictureInPictureExit size='24px' strokeWidth='2' />
                </div>
              {:else}
                <div transition:scaleBlurFade class='absolute'>
                  <PictureInPictureOff size='24px' strokeWidth='2' />
                </div>
              {/if}
            </Button>
            {#if $displays.length}
              <Button class='p-3 size-12 hidden sm:flex' variant='ghost' on:click={cast} on:keydown={keywrap(cast)}>
                <!-- <Cast size='24px' fill='white' strokeWidth='2' />
            {:else} -->
                <Cast size='24px' strokeWidth='2' />
              </Button>
            {/if}
            <Button class='p-3 size-12 relative animated-icon shrink-0' variant='ghost' on:click={fullscreen} on:keydown={keywrap(fullscreen)}>
              {#if fullscreenElement}
                <div transition:scaleBlurFade class='absolute'>
                  <Minimize size='24px' class='p-0.5' strokeWidth='2.5' />
                </div>
              {:else}
                <div transition:scaleBlurFade class='absolute'>
                  <Maximize size='24px' class='p-0.5' strokeWidth='2.5' />
                </div>
              {/if}
            </Button>
          </div>
        </div>
      {/if}
    </div>
  {:else}
    <div class='absolute w-full left-0 bottom-0 flex justify-center'>
      <Button variant='ghost' class='drop-shadow-[0_0_7px_#000] mb-1 relative' size='icon' on:pointerdown={e => { e.stopPropagation(); playPause() }}>
        {#if paused}
          <div transition:scaleBlurFade class='absolute'>
            <Play size={iconSizes.lg} fill='currentColor' class='px-0.5' />
          </div>
        {:else}
          <div transition:scaleBlurFade class='absolute'>
            <Pause size={iconSizes.lg} fill='currentColor' strokeWidth='1' />
          </div>
        {/if}
      </Button>
    </div>
  {/if}
</div>
{#if $w2globby && !isMiniplayer && chatOpen}
  <W2GChatPanel />
{/if}

<style>
  .fitWidth :global(.deband-canvas) {
    object-fit: cover !important;
  }

  .seeking :global(.deband-canvas), .pip :global(.deband-canvas), .seeking :global(.JASSUB), .seeking :global(.PGS) {
    display: none;
  }

  .gradient {
    background: linear-gradient(to top, oklab(0 0 0 / 0.85) 0%, oklab(0 0 0 / 0.7) 35%, oklab(0 0 0 / 0) 100%);
  }

  /* .gradient-to-bottom {
    background: linear-gradient(to bottom, oklab(0 0 0 / 0.85) 0%, oklab(0 0 0 / 0.7) 35%, oklab(0 0 0 / 0) 100%);
  } */
</style>
