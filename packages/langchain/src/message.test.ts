import {
  AIMessage,
  AIMessageChunk,
  FunctionMessage,
  HumanMessage,
  RemoveMessage,
  SystemMessage,
  ToolMessage
} from '@langchain/core/messages';

import { isMessageOfType } from './message.ts';

import type { ToolMessageFields } from '@langchain/core/messages';

describe('isMessageOfType', () => {
  it.each([
    ['ai', new AIMessage('Assistant message')],
    ['function', new FunctionMessage({ content: 'Result', name: 'test' })],
    ['human', new HumanMessage('User message')],
    ['system', new SystemMessage('System message')],
    ['tool', new ToolMessage({ content: 'Result', tool_call_id: 'call-id' })]
  ] as const)('recognizes %s messages', (type, message) => {
    expect(isMessageOfType(message, type)).toBe(true);
  });

  it('rejects messages with a different role', () => {
    expect(isMessageOfType(new HumanMessage('User message'), 'ai')).toBe(false);
  });

  it('rejects unsupported message types', () => {
    expect(isMessageOfType(new RemoveMessage({ id: 'message-id' }), 'ai')).toBe(
      false
    );
  });

  it('recognizes message chunks by their role', () => {
    expect(isMessageOfType(new AIMessageChunk('Partial response'), 'ai')).toBe(
      true
    );
  });

  it('leaves malformed content for the mapper to normalize', () => {
    const message = new ToolMessage({
      content: {} as unknown as ToolMessageFields['content'],
      tool_call_id: 'call-id'
    });

    expect(isMessageOfType(message, 'tool')).toBe(true);
  });
});
