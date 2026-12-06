import { expect, test, vi } from 'vitest';
import * as Y from 'yjs';

import { effects } from '../../effects.js';
import { InlineEditor } from '../../inline/index.js';

effects();

test.each([
  // text, caret index, selection length, target length (-1 = outside), result
  ['hello', 0, 0, null, 'ello'],
  ['hello', 2, 0, null, 'helo'],
  ['hello', 5, 0, null, 'hello'],
  ['', 0, 0, null, ''],
  ['👨‍👩‍👧‍👦hello', 0, 0, null, 'hello'],
  ['e\u0301hello', 0, 0, null, 'hello'],
  ['hello', 0, 0, -1, 'ello'],
  ['hello', 0, 0, 0, 'ello'],
  ['hello', 0, 0, 1, 'ello'],
  ['hello', 0, 2, 0, 'llo'],
])(
  'forward delete: %s at %i, selection %i, target %s → %s',
  async (text, index, length, targetLength, expected) => {
    const ctx = await setupInlineEditor(text);
    try {
      const range = ctx.editor.toDomRange({ index, length });
      expect(range).not.toBeNull();
      setNativeSelection(range!);
      const target =
        targetLength !== null && targetLength >= 0
          ? ctx.editor.toDomRange({ index, length: targetLength })!
          : document.createRange();
      if (targetLength === -1) target.selectNodeContents(ctx.outside);
      const event = {
        inputType: 'deleteContentForward',
        data: null,
        dataTransfer: null,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        getTargetRanges: () => (targetLength === null ? [] : [target]),
      } as unknown as InputEvent;

      await (ctx.editor.eventService as any)._onBeforeInput(event);

      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(ctx.editor.yTextString).toBe(expected);
      expect(ctx.editor.getInlineRange()).toEqual({ index, length: 0 });
    } finally {
      await teardownInlineEditor(ctx);
    }
  }
);

async function setupInlineEditor(text: string) {
  const yDoc = new Y.Doc();
  const yText = yDoc.getText('text');
  yText.insert(0, text);

  const editor = new InlineEditor(yText);
  const root = document.createElement('div');
  const outside = document.createElement('div');
  outside.textContent = 'outside';

  document.body.append(root, outside);
  editor.mount(root);
  await editor.waitForUpdate();

  return { editor, root, outside };
}

function setNativeSelection(range: Range) {
  const selection = document.getSelection();
  if (!selection) {
    throw new Error('Selection is not available');
  }
  selection.removeAllRanges();
  selection.addRange(range);
}

function clearNativeSelection() {
  const selection = document.getSelection();
  selection?.removeAllRanges();
}

async function teardownInlineEditor(
  ctx: Awaited<ReturnType<typeof setupInlineEditor>>
) {
  clearNativeSelection();
  ctx.editor.unmount();
  ctx.root.remove();
  ctx.outside.remove();
}

test('beforeinput prevents native edits for selection partially outside inline root', async () => {
  const ctx = await setupInlineEditor('hello');
  try {
    const range = ctx.editor.toDomRange({ index: 1, length: 0 });
    expect(range).not.toBeNull();
    range!.setEnd(ctx.outside, 0);
    setNativeSelection(range!);

    const preventDefault = vi.fn();
    const event = {
      inputType: 'deleteContentForward',
      data: null,
      dataTransfer: null,
      preventDefault,
      stopPropagation: vi.fn(),
      getTargetRanges: () => [],
    } as unknown as InputEvent;

    await (ctx.editor.eventService as any)._onBeforeInput(event);

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(ctx.editor.yTextString).toBe('h');
  } finally {
    await teardownInlineEditor(ctx);
  }
});

test('beforeinput does not intercept when selection spans another inline root', async () => {
  const ctx1 = await setupInlineEditor('abc');
  const ctx2 = await setupInlineEditor('xyz');
  try {
    const startRange = ctx1.editor.toDomRange({ index: 1, length: 0 });
    const endRange = ctx2.editor.toDomRange({ index: 1, length: 0 });
    expect(startRange).not.toBeNull();
    expect(endRange).not.toBeNull();

    const selectionRange = document.createRange();
    selectionRange.setStart(
      startRange!.startContainer,
      startRange!.startOffset
    );
    selectionRange.setEnd(endRange!.endContainer, endRange!.endOffset);
    setNativeSelection(selectionRange);

    const preventDefault = vi.fn();
    const event = {
      inputType: 'deleteContentForward',
      data: null,
      dataTransfer: null,
      preventDefault,
      stopPropagation: vi.fn(),
      getTargetRanges: () => [],
    } as unknown as InputEvent;

    await (ctx1.editor.eventService as any)._onBeforeInput(event);

    expect(preventDefault).not.toHaveBeenCalled();
    expect(ctx1.editor.yTextString).toBe('abc');
  } finally {
    await teardownInlineEditor(ctx1);
    await teardownInlineEditor(ctx2);
  }
});

test('beforeinput ignores un-resolvable target range and still applies input', async () => {
  const ctx = await setupInlineEditor('hello world');
  try {
    const range = ctx.editor.toDomRange({ index: 0, length: 5 });
    expect(range).not.toBeNull();
    setNativeSelection(range!);

    const preventDefault = vi.fn();
    const event = {
      inputType: 'insertText',
      data: 'x',
      dataTransfer: null,
      preventDefault,
      stopPropagation: vi.fn(),
      getTargetRanges: () => [
        {
          startContainer: ctx.outside,
          startOffset: 0,
          endContainer: ctx.outside,
          endOffset: 0,
        },
      ],
    } as unknown as InputEvent;

    await (ctx.editor.eventService as any)._onBeforeInput(event);

    expect(preventDefault).toHaveBeenCalledOnce();
    expect(ctx.editor.yTextString).toBe('x world');
  } finally {
    await teardownInlineEditor(ctx);
  }
});

test('beforeinput replaces a full selection when the target range starts at the inline root', async () => {
  const ctx = await setupInlineEditor('a+b=c');
  try {
    const range = ctx.editor.toDomRange({ index: 0, length: 5 });
    expect(range).not.toBeNull();
    setNativeSelection(range!);

    // Firefox reports the target range of a select-all from before the first line.
    const line = ctx.root.querySelector('v-line')!;
    const lineOffset = Array.from(ctx.root.childNodes).indexOf(line);
    const event = {
      inputType: 'insertText',
      data: 'x',
      dataTransfer: null,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
      getTargetRanges: () => [
        {
          startContainer: ctx.root,
          startOffset: lineOffset,
          endContainer: range!.endContainer,
          endOffset: range!.endOffset,
        },
      ],
    } as unknown as InputEvent;

    await (ctx.editor.eventService as any)._onBeforeInput(event);

    expect(ctx.editor.yTextString).toBe('x');
  } finally {
    await teardownInlineEditor(ctx);
  }
});
