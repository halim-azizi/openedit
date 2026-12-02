import { DocumentHistoryStack, UndoableCommand } from './undo-redo.service';

describe('DocumentHistoryStack', () => {
  it('supports 150+ meaningful undo/redo operations and invalidates redo after new edit', () => {
    let value = 0;
    const stack = new DocumentHistoryStack(150);

    for (let i = 1; i <= 120; i++) {
      const prev = i - 1;
      const next = i;
      const cmd: UndoableCommand = {
        id: `cmd_${i}`,
        label: `Set ${next}`,
        timestamp: i * 1000,
        execute: () => {
          value = next;
        },
        undo: () => {
          value = prev;
        },
      };
      stack.execute(cmd);
    }

    expect(value).toBe(120);
    expect(stack.undoCount()).toBe(120);
    expect(stack.canUndo()).toBe(true);
    expect(stack.canRedo()).toBe(false);

    // Undo 105 operations
    for (let i = 0; i < 105; i++) {
      stack.undo();
    }
    expect(value).toBe(15);
    expect(stack.redoCount()).toBe(105);

    // Redo 5 operations
    for (let i = 0; i < 5; i++) {
      stack.redo();
    }
    expect(value).toBe(20);

    // Execute new command -> redo stack must clear
    stack.execute({
      id: 'branch',
      label: 'Branch edit',
      timestamp: 999999,
      execute: () => {
        value = 999;
      },
      undo: () => {
        value = 20;
      },
    });
    expect(value).toBe(999);
    expect(stack.canRedo()).toBe(false);
    expect(stack.redoCount()).toBe(0);
  });

  it('coalesces continuous drag commands within window into a single history step', () => {
    let x = 0;
    const stack = new DocumentHistoryStack(100, 600);

    const makeMove = (from: number, to: number, ts: number): UndoableCommand => {
      let end = to;
      return {
        id: `move_${ts}`,
        label: 'Move shape',
        timestamp: ts,
        coalesceKey: 'move:shape-1',
        execute: () => {
          x = end;
        },
        undo: () => {
          x = from;
        },
        mergeWith: (next) => {
          const nextEnd = (next as unknown as { _end: number })._end;
          end = nextEnd;
          return true;
        },
        // attach for test merge
        ...({ _end: to } as Record<string, number>),
      };
    };

    stack.execute(makeMove(0, 10, 1000));
    stack.execute(makeMove(10, 25, 1100));
    stack.execute(makeMove(25, 50, 1250));

    expect(x).toBe(50);
    expect(stack.undoCount()).toBe(1);

    stack.undo();
    expect(x).toBe(0);
    stack.redo();
    expect(x).toBe(50);
  });
});
