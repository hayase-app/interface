<script lang='ts'>
  import { BookmarkButton, FavoriteButton, PlayButton } from '../button/extra'
  import { Banner } from '../img'
  import Load from '../img/load.svelte'

  import YoutubeIframe from './YoutubeIframe.svelte'
  import Videoframe from './videoframe.svelte'

  import { desc, duration, format, season, title, type Media } from '#lib/modules/anilist'
  import { list, of } from '#lib/modules/auth'
  import { settings, SUPPORTS } from '#lib/modules/settings'
  import { cn, type TraceAnime } from '#lib/utils'

  export let media: Media

  export let trace: TraceAnime | undefined = undefined

  let className = ''
  export { className as class }

  let hideFrame: boolean | null = null
  function hide (e: CustomEvent<boolean>) {
    hideFrame = e.detail
  }

  $: status = list(media)
  $: ofStore = of(media)
  $: spoiler = $settings.hideSpoilers && ['CURRENT', 'PLANNING'].includes($status!)
</script>

<div class={cn('!absolute w-[17.5rem] h-80 left-1/2 right-1/2 top-0 bottom-0 m-auto bg-muted z-30 rounded cursor-pointer absolute-container', className)}>
  <div class='h-[45%] banner relative bg-background rounded-t'>
    {#if trace}
      {#if !SUPPORTS.isUnderPowered}
        <Load src={trace.image} alt={media.title?.english} class={cn('object-cover size-full blur-2xl saturate-200 absolute -z-10', hideFrame === false && 'hidden')} />
      {/if}
      <Load src={trace.image} alt={media.title?.english} class='object-cover size-full rounded-t' />
      <Videoframe src={trace.video} on:hide={hide} />
    {:else}
      {#if !SUPPORTS.isUnderPowered}
        <Banner {media} class={cn('object-cover size-full !blur-2xl !saturate-200 absolute -z-10', hideFrame === false && 'hidden')} />
      {/if}
      <Banner {media} class='object-cover size-full rounded-t' />
      {#if media.trailer?.id && !hideFrame && !SUPPORTS.isUnderPowered}
        <YoutubeIframe id={media.trailer.id} on:hide={hide} />
      {/if}
    {/if}
  </div>
  <div class='w-full px-4 bg-muted relative z-10'>
    <div class='text-lg font-bold truncate inline-block w-full text-foreground pt-2' title={title(media)}>
      {title(media)}
    </div>
    <div class='flex flex-row'>
      <PlayButton {media} class='grow' />
      <FavoriteButton {media} class='ml-2' />
      <BookmarkButton {media} class='ml-2' />
    </div>
    <div class='details text-foreground capitalize pt-3 pb-2 flex text-[11px] overflow-clip text-ellipsis text-nowrap'>
      <span class='text-nowrap flex items-center'>
        {format(media)}
      </span>
      <span class='text-nowrap flex items-center'>
        {$ofStore ?? duration(media) ?? 'N/A' }
      </span>
      <span class='text-nowrap flex items-center'>
        {season(media)}
      </span>
      {#if media.weightedScore && !spoiler}
        <span class='text-nowrap flex items-center text-ellipsis'>
          {media.weightedScore}%
        </span>
      {/if}
    </div>
    <div class='size-full overflow-clip text-[.7rem] text-muted-foreground line-clamp-4'>
      {desc(media)}
    </div>
  </div>
</div>

<style>
  .banner::after {
    content: '';
    position: absolute;
    left: 0 ; bottom: 0;
    /* when clicking, translate fucks up the position, and video might leak down 1 or 2 pixels, stickig under the gradient, look bad */
    margin-bottom: -2px;
    width: 100%; height: 100% ;
    background: linear-gradient(180deg, hsla(from var(--muted, #000) h s l / 0) 0%, hsla(from var(--muted, #0a0a0a) h s l / 0) 80%, hsla(from var(--muted, #0a0a0a) h s l / 0.89) 95%, var(--muted, #0a0a0a) 100%);
  }
  .absolute-container {
    --offset-x: -50%;
    will-change: transform;
    animation: 0.3s ease 0s 1 load-in;
    transform: translate3d(var(--offset-x), 0, 0) rotate(var(--tw-rotate)) skewX(var(--tw-skew-x)) skewY(var(--tw-skew-y)) scaleX(1) scaleY(1);
    opacity: 1;
  }
  /* Do not use position: fixed here: the scroll chain follows the containing block, so wheel input over a fixed preview does not scroll the page.
     The containing block must be the page scroller. The pages make the scroller relative and the elements between the scroller and the preview static for this @supports condition. */
  @supports (anchor-scope: --card) {
    .absolute-container {
      --offset-x: 0;
      position-anchor: --card;
      inset: auto;
      left: clamp(0.5rem, anchor(center) - 9rem, 100% - 18rem);
      top: calc(anchor(center) - 10rem);
      margin: 0;
    }
  }
  /* The card wrapper does not scale on press while the preview shows, because a transform makes the wrapper the containing block of the preview. */
  :global(:active) > .absolute-container {
    transition: scale 0.1s ease-in-out;
    scale: 0.98;
  }
  @keyframes load-in {
    from {
      opacity: 0;
      transform: translate3d(var(--offset-x), 1.2rem, 0) rotate(var(--tw-rotate)) skewX(var(--tw-skew-x)) skewY(var(--tw-skew-y)) scaleX(0.95) scaleY(0.95);
    }
  }
</style>
