<script lang='ts'>
  import Dagre from '@dagrejs/dagre'
  import Galaxy from '@lucide/svelte/icons/galaxy'
  import Maximize2 from '@lucide/svelte/icons/maximize-2'
  import Minimize2 from '@lucide/svelte/icons/minimize-2'
  import { SvelteFlow, Background, useSvelteFlow, type Node, type Edge, Controls, ControlButton, type NodeTypes } from '@xyflow/svelte'
  import '@xyflow/svelte/dist/style.css'
  import { writable } from 'simple-store-svelte'
  import { onMount } from 'svelte'

  import TextNode from './TextNode.svelte'

  import type { Media } from '#lib/modules/anilist'
  import type { FullMedia } from '#lib/modules/anilist/queries'
  import type { FragmentOf } from 'gql.tada'

  import Refresh from '#lib/components/icons/animated/refresh.svelte'
  import { client } from '#lib/modules/anilist'
  import { cn } from '#lib/utils'

  export let media: Media

  export let expanded: boolean

  const showSameUniverse = writable(false)

  // the client gives back the same tree for each media that the tree registered, so the graph does not reset when navigating to a relation
  $: nodesStore = client.relationsTree(media, $showSameUniverse)

  const nodes = writable<Node[]>([])
  const edges = writable<Edge[]>([])

  $: $nodes = [...$nodesStore.nodes.values()]
  $: $edges = [...$nodesStore.edges.values()]

  const { fitView } = useSvelteFlow()

  $: media && onLayout()

  $: $nodesStore && fitAndLayout()

  function getLayoutedElements (_nodes: Node[], _edges: Edge[]) {
    const g = new Dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}))
    g.setGraph({ rankdir: 'LR', edgesep: 50, nodesep: 50, ranksep: 120, ranker: 'tight-tree' })

    _edges.forEach((edge) => g.setEdge(edge.source, edge.target))
    _nodes.forEach((node) => {
      const media = node.data.media as FragmentOf<typeof FullMedia>
      g.setNode(node.id, {
        ...node,
        width: node.measured?.width ?? 180,
        height: node.measured?.height ?? 48.6 + Math.ceil((media.title?.userPreferred?.length ?? 1) / 20) * 19.2
      })
    })

    Dagre.layout(g)

    return {
      _nodes: _nodes.map((node) => {
        const position = g.node(node.id)
        // We are shifting the dagre node position (anchor=center center) to the top left
        // so it matches the Svelte Flow node anchor point (top left).
        const x = position.x - (node.measured?.width ?? 0) / 2
        const y = position.y - (node.measured?.height ?? 0) / 2

        return {
          ...node,
          data: {
            ...node.data,
            current: node.data.id === media.id
          },
          type: 'customText',
          position: { x, y },
          sourcePosition: 'right',
          targetPosition: 'left'
        }
      }) as Node[],
      _edges: _edges.map(e => ({
        ...e,
        style: (e.data?.ids as number[]).includes(media.id) ? '--xy-edge-stroke: var(--custom)' : '',
        labelStyle: (e.data?.ids as number[]).includes(media.id) ? '--xy-edge-label-color: var(--custom)' : ''
      }))
    }
  }

  function onLayout () {
    const { _nodes, _edges } = getLayoutedElements($nodes, $edges)

    $nodes = _nodes
    $edges = _edges
  }
  function fitAndLayout () {
    onLayout()
    fitView()
  }

  // turbo hacky but cba
  let frameId: number
  function loopFitView () {
    cancelAnimationFrame(frameId)
    fitView()
    frameId = requestAnimationFrame(loopFitView)
  }

  let timeoutId: ReturnType<typeof setTimeout>
  function expand () {
    expanded = !expanded
    loopFitView()
    clearTimeout(timeoutId)
    timeoutId = setTimeout(() => {
      cancelAnimationFrame(frameId)
      if (expanded) document.querySelector('.svelte-flow')?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
      fitView()
    }, 150)
  }

  function refresh () {
    const tree = client._relationsTreeCache.get(media.id)
    if (tree) client._generateRelationsTree(tree, media, true)
  }

  onMount(() => {
    fitAndLayout()
    setTimeout(fitAndLayout)
  })

  const nodeTypes = {
    customText: TextNode as unknown as NodeTypes['customText']
  }
</script>

<SvelteFlow nodes={$nodes} edges={$edges} colorMode='dark'
  proOptions={{ hideAttribution: true }}
  nodesConnectable={false}
  nodesDraggable={false}
  panOnScroll={false}
  zoomOnScroll={expanded}
  preventScrolling={expanded}
  zoomActivationKey={['Control', 'Meta', 'Ctrl', 'Shift', 'ShiftLeft']}
  onlyRenderVisibleElements={true}
  minZoom={0}
  maxZoom={1.2}
  {nodeTypes}
  elementsSelectable={false}
  class='!overflow-clip'>
  <Background bgColor='black' />
  <Controls showLock={false} orientation='horizontal'>
    <ControlButton onclick={expand}>
      {#if expanded}
        <Minimize2 />
      {:else}
        <Maximize2 />
      {/if}
    </ControlButton>
    <ControlButton onclick={refresh} class='animated-icon'>
      <Refresh />
    </ControlButton>
    {#if $nodesStore.hasSameUniverse}
      <ControlButton onclick={() => { $showSameUniverse = !$showSameUniverse }} title={$showSameUniverse ? 'Hide same universe relations' : 'Show same universe relations'} class={cn('[&_svg]:!fill-none', $showSameUniverse && '[&_svg]:!stroke-custom')}>
        <Galaxy />
      </ControlButton>
    {/if}
  </Controls>
</SvelteFlow>
