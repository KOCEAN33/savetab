<script lang="ts" module>
  /** What a menu hangs from: a button, or the point of a right-click. */
  export interface Anchor {
    getBoundingClientRect(): DOMRect;
  }
  export const pointAnchor = (x: number, y: number): Anchor => ({ getBoundingClientRect: () => new DOMRect(x, y, 0, 0) });
</script>

<script lang="ts">
  import { untrack, type Snippet } from 'svelte';

  let { anchor, onclose, children }: { anchor: Anchor; onclose: () => void; children: Snippet } = $props();

  /** Gap in px kept between the menu and the viewport edge. */
  const EDGE = 8;

  let el = $state<HTMLElement>();
  let pos = $state({ left: 0, top: 0 });

  const isInside = (target: EventTarget | null) =>
    el?.contains(target as Node) || (anchor instanceof Node && anchor.contains(target as Node));

  /** Hang below the button, right edges aligned, or from the point, and stay inside the viewport. */
  $effect(() => {
    if (!el) return;
    const r = anchor.getBoundingClientRect();
    const left = r.width === 0 ? r.left : r.right - el.offsetWidth;
    pos = {
      left: Math.max(EDGE, Math.min(left, innerWidth - el.offsetWidth - EDGE)),
      top: Math.max(EDGE, Math.min(r.bottom + EDGE / 2, innerHeight - el.offsetHeight - EDGE)),
    };
    untrack(() => entries()[0]?.focus({ preventScroll: true }));
  });

  const entries = () => [...(el?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      onclose();
      if (anchor instanceof HTMLElement) anchor.focus();
    }
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const at = entries().indexOf(document.activeElement as HTMLElement);
    if (step === 0 || at === -1) return;
    e.preventDefault();
    entries().at((at + step) % entries().length)?.focus();
  }
</script>

<svelte:window
  onclick={(e) => !isInside(e.target) && onclose()}
  {onkeydown}
  onscrollcapture={(e) => !el?.contains(e.target as Node) && onclose()}
/>

<div class="menu" role="menu" bind:this={el} style:left="{pos.left}px" style:top="{pos.top}px">
  {@render children()}
</div>
