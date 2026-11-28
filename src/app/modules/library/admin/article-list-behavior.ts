import { listItemSchema, paragraphSchema } from '@milkdown/kit/preset/commonmark';
import type { Ctx } from '@milkdown/kit/ctx';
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

      // Remove the list too if this was its last item, but keep all ancestor
      // items and their content intact.
      const removeDepth = cursor.node(listDepth).childCount === 1 ? listDepth : itemDepth;
      const paragraph = blank ? paragraphSchema.type(ctx).create() : cursor.parent;
      const tr = state.tr;
      const from = cursor.before(removeDepth);
      const to = cursor.after(removeDepth);
      let paragraphPos: number;
      if (removeDepth === outerListDepth) {
        paragraphPos = from;
        tr.replaceWith(from, to, paragraph);
      } else {
        tr.delete(from, to);
        paragraphPos = tr.mapping.map(cursor.after(outerListDepth));
        tr.insert(paragraphPos, paragraph);
      }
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
