import { Extension, Node, mergeAttributes } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import { TableCell, TableHeader } from '@tiptap/extension-table';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    pageBreak: {
      insertPageBreak: () => ReturnType;
    };
    indent: {
      increaseIndent: () => ReturnType;
      decreaseIndent: () => ReturnType;
    };
  }
}

export const PageBreakNode = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'div[data-page-break="true"]' }, { tag: 'hr[data-page-break="true"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-page-break': 'true',
        class: 'oe-page-break',
        contenteditable: 'false',
        role: 'separator',
        'aria-label': 'Manual page break',
      }),
    ];
  },

  addCommands() {
    return {
      insertPageBreak:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    };
  },
});

export const IndentExtension = Extension.create({
  name: 'indent',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (el) => {
              const ml = el.style.marginLeft;
              if (!ml) return 0;
              const px = Number.parseInt(ml, 10);
              return Number.isFinite(px) ? Math.max(0, Math.min(8, Math.round(px / 32))) : 0;
            },
            renderHTML: (attrs) => {
              const level = Number(attrs['indent'] || 0);
              if (level <= 0) return {};
              return { style: `margin-left: ${level * 32}px` };
            },
          },
        },
      },
    ];
  },

  addCommands() {
    const updateIndent =
      (delta: number) =>
      ({
        state,
        dispatch,
      }: {
        state: import('@tiptap/pm/state').EditorState;
        dispatch?: (tr: import('@tiptap/pm/state').Transaction) => void;
      }) => {
        const { from, to } = state.selection;
        let tr = state.tr;
        let changed = false;
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (node.type.name === 'paragraph' || node.type.name === 'heading') {
            const current = Number(node.attrs['indent'] || 0);
            const next = Math.max(0, Math.min(8, current + delta));
            if (next !== current) {
              tr = tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next });
              changed = true;
            }
          }
        });
        if (changed && dispatch) {
          dispatch(tr);
        }
        return changed;
      };

    return {
      increaseIndent: () => updateIndent(1),
      decreaseIndent: () => updateIndent(-1),
    };
  },
});

export const ResizableImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      alt: {
        default: 'Embedded document image',
        parseHTML: (el) => el.getAttribute('alt') || 'Embedded document image',
        renderHTML: (attrs) => ({ alt: attrs['alt'] || 'Embedded document image' }),
      },
      width: {
        default: null,
        parseHTML: (el) => el.getAttribute('width') || el.style.width || null,
        renderHTML: (attrs) => (attrs['width'] ? { style: `width: ${attrs['width']}` } : {}),
      },
      align: {
        default: 'left',
        parseHTML: (el) => el.getAttribute('data-align') || 'left',
        renderHTML: (attrs) => {
          const align = attrs['align'] || 'left';
          const style =
            align === 'center'
              ? 'display: block; margin-left: auto; margin-right: auto;'
              : align === 'right'
                ? 'display: block; margin-left: auto;'
                : '';
          return { 'data-align': align, ...(style ? { style } : {}) };
        },
      },
    };
  },
});

export const StyledTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      backgroundColor: {
        default: null,
        parseHTML: (el) => el.style.backgroundColor || null,
        renderHTML: (attrs) =>
          attrs['backgroundColor']
            ? { style: `background-color: ${attrs['backgroundColor']}` }
            : {},
      },
    };
  },
});

export const StyledTableHeader = TableHeader.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      backgroundColor: {
        default: null,
        parseHTML: (el) => el.style.backgroundColor || null,
        renderHTML: (attrs) =>
          attrs['backgroundColor']
            ? { style: `background-color: ${attrs['backgroundColor']}` }
            : {},
      },
    };
  },
});
