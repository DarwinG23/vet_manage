import { useRef } from 'react';
import type { ClipboardEvent, FormEvent, InputHTMLAttributes } from 'react';

type ValidatedNumericInputProps = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'type' | 'value' | 'onChange' | 'onBeforeInput' | 'onPaste'
> & {
  value: string;
  accepts: (value: string) => boolean;
  onValueChange: (value: string) => void;
  onRejected?: (candidate: string, currentValue: string) => void;
  onResetRejected?: () => void;
};

type Selection = { start: number; end: number; wholeValue: boolean };

function selectionOf(input: HTMLInputElement): Selection {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  return { start, end, wholeValue: input.value.length > 0 && start === 0 && end === input.value.length };
}

function valueWithInsertion(input: HTMLInputElement, insertion: string) {
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  return input.value.slice(0, start) + insertion + input.value.slice(end);
}

function selectionBeforeChange(previousValue: string, nextValue: string): Selection {
  let start = 0;
  while (start < previousValue.length && start < nextValue.length && previousValue[start] === nextValue[start]) {
    start += 1;
  }
  let previousEnd = previousValue.length;
  let nextEnd = nextValue.length;
  while (previousEnd > start && nextEnd > start && previousValue[previousEnd - 1] === nextValue[nextEnd - 1]) {
    previousEnd -= 1;
    nextEnd -= 1;
  }
  return {
    start,
    end: previousEnd,
    wholeValue: previousValue.length > 0 && start === 0 && previousEnd === previousValue.length,
  };
}

function sameSelection(left: Selection, right: Selection) {
  return left.start === right.start && left.end === right.end;
}

export function ValidatedNumericInput({
  value,
  accepts,
  onValueChange,
  onRejected,
  onResetRejected,
  ...inputProps
}: ValidatedNumericInputProps) {
  const rejectedSelection = useRef<Selection | null>(null);
  const keepRejectedMessageForChange = useRef(false);

  function clearRejectedSelection() {
    if (!rejectedSelection.current) return;
    rejectedSelection.current = null;
    keepRejectedMessageForChange.current = false;
    onResetRejected?.();
  }

  function reject(event: FormEvent<HTMLInputElement> | ClipboardEvent<HTMLInputElement>, candidate: string) {
    event.preventDefault();
    rejectedSelection.current = selectionOf(event.currentTarget);
    keepRejectedMessageForChange.current = false;
    onRejected?.(candidate, event.currentTarget.value);
  }

  function handleBeforeInput(event: FormEvent<HTMLInputElement>) {
    const inputEvent = event.nativeEvent as InputEvent;
    if (inputEvent.inputType?.startsWith('delete')) {
      clearRejectedSelection();
      onResetRejected?.();
      return;
    }
    if (inputEvent.inputType?.startsWith('insertFromPaste') || inputEvent.inputType?.startsWith('insertFromDrop')) return;
    if (!inputEvent.inputType?.startsWith('insert') || typeof inputEvent.data !== 'string' || inputEvent.data === '') return;

    const input = event.currentTarget;
    const selection = selectionOf(input);
    const candidate = valueWithInsertion(input, inputEvent.data);
    const explicitReplacement = selection.wholeValue && accepts(candidate);
    if (rejectedSelection.current) {
      if (explicitReplacement || !sameSelection(rejectedSelection.current, selection)) clearRejectedSelection();
      else keepRejectedMessageForChange.current = true;
    }
    if (!accepts(candidate)) reject(event, candidate);
  }

  function handlePaste(event: ClipboardEvent<HTMLInputElement>) {
    const candidate = valueWithInsertion(event.currentTarget, event.clipboardData.getData('text'));
    if (!accepts(candidate)) {
      reject(event, candidate);
      return;
    }
    keepRejectedMessageForChange.current = false;
    clearRejectedSelection();
    onResetRejected?.();
  }

  return (
    <input
      {...inputProps}
      type="text"
      value={value}
      onBeforeInput={handleBeforeInput}
      onPaste={handlePaste}
      onChange={(event) => {
        const nextValue = event.currentTarget.value;
        if (nextValue === value) return;
        if (!accepts(nextValue)) {
          rejectedSelection.current = selectionBeforeChange(value, nextValue);
          keepRejectedMessageForChange.current = false;
          onRejected?.(nextValue, value);
          return;
        }
        const changeSelection = selectionBeforeChange(value, nextValue);
        const preserveMessage = keepRejectedMessageForChange.current
          || Boolean(rejectedSelection.current && sameSelection(rejectedSelection.current, changeSelection)
            && !(rejectedSelection.current.wholeValue && changeSelection.wholeValue));
        keepRejectedMessageForChange.current = false;
        if (!preserveMessage) {
          clearRejectedSelection();
          onResetRejected?.();
        }
        onValueChange(nextValue);
      }}
    />
  );
}
