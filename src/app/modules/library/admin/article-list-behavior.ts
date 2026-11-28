import { listItemSchema, orderedListSchema, paragraphSchema } from '@milkdown/kit/preset/commonmark';
import type { Ctx } from '@milkdown/kit/ctx';
import { Fragment, type Node } from '@milkdown/kit/prose/model';
import { liftListItem } from '@milkdown/kit/prose/schema-list';
import { type Selection, TextSelection } from '@milkdown/kit/prose/state';
import { $shortcut } from '@milkdown/kit/utils';

export const articleListItemConfig = {
  bulletIcon: '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3.5"/></svg>',
};

function listItemCursor(ctx: Ctx, selection: Selection) {
  const cursor = selection instanceof TextSelection && selection.$cursor;
  if (!cursor || cursor.depth < 3 || cursor.parent.type !== paragraphSchema.type(ctx)) return null;

  const item = cursor.node(-1);
  return item.type === listItemSchema.type(ctx) && item.childCount === 1 ? cursor : null;
}

function isBlankParagraph({ textContent, content }: { textContent: string; content: { size: number } }) {
  // Treat spaces as empty, but don't discard inline images or hard breaks.
  return !textContent.trim() && textContent.length === content.size;
}

export const articleListBehavior = $shortcut(ctx => ({
  ExitListHierarchy: {
    key: 'Backspace',
    priority: 100,
    onRun: () => (state, dispatch) => {
      const cursor = listItemCursor(ctx, state.selection);
      if (!cursor) return false;
      const blank = isBlankParagraph(cursor.parent);
      // Only intercept Backspace at the item boundary, not while deleting text.
      if (cursor.parentOffset !== 0 && !blank) return false;
      if (!dispatch) return true;

      const itemDepth = cursor.depth - 1;
      const listDepth = itemDepth - 1;
      let outerListDepth = listDepth;
      const itemType = cursor.node(itemDepth).type;
      for (let depth = listDepth - 1; depth >= 2; depth--) {
        if (cursor.node(depth).type === itemType) outerListDepth = depth - 1;
      }

      const paragraph = blank ? paragraphSchema.type(ctx).create() : cursor.parent;
      const orderedList = orderedListSchema.type(ctx);
      let before: Node | null = null;
      const after: Node[] = [];
      // A plain paragraph can't sit inside a list. Split at the current line
      // so content above stays above it and later bullets stay below it.
      for (let depth = listDepth; depth >= outerListDepth; depth--) {
        const node = cursor.node(depth);
        const start = cursor.start(depth);
        const leading = node.content.cut(0, cursor.before(depth + 1) - start);
        const trailing = node.content.cut(cursor.after(depth + 1) - start);
        const left: Fragment = before ? leading.append(Fragment.from(before)) : leading;
        before = left.size ? node.copy(left) : null;
        if (trailing.size) {
          if (node.type === orderedList) {
            const order = node.attrs['order'] + cursor.index(depth) + 1;
            after.push(node.type.create({ ...node.attrs, order }, trailing));
          } else if (node.type === itemType) {
            trailing.forEach(child => after.push(child));
          } else {
            after.push(node.copy(trailing));
          }
        }
      }
      const from = cursor.before(outerListDepth);
      const paragraphPos = from + (before?.nodeSize ?? 0);
      const tr = state.tr.replaceWith(from, cursor.after(outerListDepth), [
        ...(before ? [before] : []), paragraph, ...after,
      ]);
      dispatch(tr.setSelection(TextSelection.create(tr.doc, paragraphPos + 1)).scrollIntoView());
      return true;
    },
  },
  ExitEmptyListItem: {
    key: 'Enter',
    priority: 100,
    onRun: () => (state, dispatch) => {
      const cursor = listItemCursor(ctx, state.selection);
      if (!cursor || !isBlankParagraph(cursor.parent)) return false;
      const item = cursor.node(-1);
      const { content } = cursor.parent;

      return liftListItem(item.type)(state, dispatch && (tr => {
        if (content.size) {
          const { $from } = tr.selection;
          tr.delete($from.start(), $from.end());
        }
        dispatch(tr);
      }));
    },
  },
}));
