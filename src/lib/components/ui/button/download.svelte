<script lang='ts'>
  import type { Media } from '#lib/modules/anilist'

  import { searchStore } from '#lib'
  import { Download } from '#lib/components/icons/animated'
  import { Button, iconSizes, type Props } from '#lib/components/ui/button'
  import * as Tooltip from '#lib/components/ui/tooltip'
  import { list, progress } from '#lib/modules/auth'
  import { clickwrap, keywrap } from '#lib/modules/navigate'
  import { settings } from '#lib/modules/settings'
  import { cn } from '#lib/utils'

  type $$Props = Props & { media: Media }

  let className: $$Props['class'] = ''
  export { className as class }
  export let media: Media

  export let size: NonNullable<$$Props['size']> = 'icon-sm'
  export let variant: NonNullable<$$Props['variant']> = 'ghost'

  $: status = list(media)
  $: progressStore = progress(media)

  function download () {
    const episode = $status === 'COMPLETED' ? 1 : ($progressStore ?? 0) + 1
    searchStore.set({ media, episode, download: true })
  }

  let tooltipOpen = false

  function openTooltip () {
    tooltipOpen = true
  }
</script>

{#if $settings.backgroundDownloads}
  <Button {size} {variant} class={cn(className, 'animated-icon')} on:click={clickwrap(download)} on:keydown={keywrap(download)}>
    <Download size={iconSizes[size]} />
  </Button>
{:else}
  <Tooltip.Root bind:open={tooltipOpen} closeOnPointerDown={false}>
    <Tooltip.Trigger let:builder asChild>
      <Button builders={[builder]} {size} {variant} class={cn(className, 'opacity-50 cursor-not-allowed animated-icon')} aria-disabled='true' on:click={clickwrap(openTooltip)} on:keydown={keywrap(openTooltip)}>
        <Download size={iconSizes[size]} />
      </Button>
    </Tooltip.Trigger>
    <Tooltip.Content>
      <p>Enable background downloads in Client &gt; Downloads</p>
    </Tooltip.Content>
  </Tooltip.Root>
{/if}
