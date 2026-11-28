import { type Node } from '@milkdown/kit/prose/model';
import { Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state';
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view';
import { $prose } from '@milkdown/kit/utils';

const foldedSections = new PluginKey<ReadonlySet<number>>('article-folded-sections');

function sectionEnd(doc: Node, pos: number, level: number) {
  let end = doc.content.size;
  doc.forEach((node, offset) => {
    if (offset > pos && offset < end && node.type.name === 'heading' && node.attrs['level'] <= level) end = offset;
  });
  return end;
}

export const articleSectionFolding = $prose(() => new Plugin<ReadonlySet<number>>({
  key: foldedSections,
  state: {
    init: () => new Set(),
    apply(tr, folded) {
      const toggle = tr.getMeta(foldedSections) as number | undefined;
      if (!folded.size && toggle === undefined) return folded;
      if (toggle === undefined && !tr.docChanged && !tr.selectionSet) return folded;
      const next = new Set<number>();
      for (const pos of folded) {
        const mapped = tr.mapping.mapResult(pos, 1);
        if (!mapped.deleted && tr.doc.nodeAt(mapped.pos)?.type.name === 'heading') next.add(mapped.pos);
      }
      if (toggle !== undefined) {
        if (next.has(toggle)) next.delete(toggle);
        else next.add(toggle);
      } else if (tr.selectionSet) {
        // Don't let keyboard navigation or a programmatic selection land in hidden content.
        const { from, to } = tr.selection;
        for (const pos of next) {
          const heading = tr.doc.nodeAt(pos)!;
          if (to >= pos + heading.nodeSize && from < sectionEnd(tr.doc, pos, heading.attrs['level'])) next.delete(pos);
        }
      }
      return next;
    },
  },
  props: {
    decorations(state) {
      const folded = foldedSections.getState(state)!;
      const decorations: Decoration[] = [];
      let hiddenBelowLevel: number | null = null;
      state.doc.forEach((node, pos, index) => {
        const isHeading = node.type.name === 'heading';
        const level = isHeading ? node.attrs['level'] as number : 0;
        if (isHeading && hiddenBelowLevel !== null && level <= hiddenBelowLevel) hiddenBelowLevel = null;
        if (hiddenBelowLevel !== null) {
          decorations.push(Decoration.node(pos, pos + node.nodeSize, { class: 'article-folded-block' }));
          return;
        }
        const following = state.doc.maybeChild(index + 1);
        if (!isHeading || !following || (following.type.name === 'heading' && following.attrs['level'] <= level)) return;

        const collapsed = folded.has(pos);
        const title = node.textContent.trim();
        decorations.push(Decoration.node(pos, pos + node.nodeSize, {
          class: collapsed ? 'article-foldable-heading article-collapsed-heading' : 'article-foldable-heading',
        }));
        decorations.push(Decoration.widget(pos + 1, (view, getPos) => {
          const button = view.dom.ownerDocument.createElement('button');
          button.type = 'button';
          button.className = 'article-section-toggle';
          button.contentEditable = 'false';
          button.setAttribute('aria-expanded', String(!collapsed));
          button.setAttribute('aria-label', `${collapsed ? 'Expand' : 'Collapse'} ${title || 'section'}`);
          button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>';
          button.addEventListener('click', () => {
            const anchor = getPos();
            if (anchor === undefined || !view.editable) return;
            const { state } = view;
            const $anchor = state.doc.resolve(anchor);
            if ($anchor.depth !== 1 || $anchor.parent.type.name !== 'heading') return;
            const headingPos = $anchor.before();
            const tr = state.tr.setMeta(foldedSections, headingPos).setMeta('addToHistory', false);
            if (!collapsed) {
              // Keep the editor's stored selection out of the blocks we're hiding.
              const { from, to } = state.selection;
              const headingEnd = headingPos + state.doc.nodeAt(headingPos)!.nodeSize;
              if (to >= headingEnd && from < sectionEnd(state.doc, headingPos, level)) {
                tr.setSelection(TextSelection.create(state.doc, anchor));
              }
            }
            const focused = button === button.ownerDocument.activeElement;
            view.dispatch(tr);
            if (focused) (view.nodeDOM(headingPos) as HTMLElement | null)
              ?.querySelector<HTMLElement>('.article-section-toggle')?.focus({ preventScroll: true });
          });
          return button;
        }, { key: JSON.stringify([collapsed, level, title]), side: -1, marks: [], stopEvent: () => true, ignoreSelection: true }));
        if (collapsed) hiddenBelowLevel = level;
      });
      return DecorationSet.create(state.doc, decorations);
    },
  },
}));
