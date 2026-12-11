import {
  anthropicMessages,
  anthropicMessagesStream,
  anthropicHaikuThinking,
  anthropicHaikuStructuredOutput,
  anthropicHaikuToolUse,
  anthropicHaikuToolRunner,
  anthropicHaikuPromptCaching
} from '@sap-ai-sdk/sample-code';

import { loadEnv } from './utils/load-env.ts';

loadEnv();

describe('Claude via Anthropic Bedrock SDK', () => {
  it('should create a message through Invoke', async () => {
    const message = await anthropicMessages();
    expect(message.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'text',
          text: expect.stringContaining('Paris')
        })
      ])
    );
  });

  it('should stream text and accumulate a final message', async () => {
    const stream = anthropicMessagesStream();
    let content = '';
    for await (const event of stream) {
      if (
        event.type === 'content_block_delta' &&
        event.delta.type === 'text_delta'
      ) {
        content += event.delta.text;
      }
    }

    expect(content).toContain('Paris');
    expect(await stream.finalText()).toBe(content);
    expect((await stream.finalMessage()).stop_reason).toBe('end_turn');
  });
});

describe('Claude Haiku 5.5 via Anthropic Bedrock SDK', () => {
  it('should answer with adaptive thinking and effort', async () => {
    const message = await anthropicHaikuThinking();
    expect(message.model).toContain('haiku');
    expect(message.stop_reason).toBe('end_turn');
    expect(JSON.stringify(message.content)).toContain('391');
  });

  it('should return structured output matching the JSON schema', async () => {
    const message = await anthropicHaikuStructuredOutput();
    const text = message.content.find(block => block.type === 'text');
    expect(JSON.parse(text?.text ?? '')).toEqual({
      city: expect.stringContaining('Paris'),
      country: expect.stringContaining('France')
    });
  });

  it('should call a tool and answer with its result', async () => {
    const { toolUse, answer } = await anthropicHaikuToolUse();
    expect(toolUse.stop_reason).toBe('tool_use');
    expect(toolUse.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'tool_use',
          name: 'get_weather',
          input: { city: expect.stringContaining('Berlin') }
        })
      ])
    );
    expect(JSON.stringify(answer.content)).toContain('12');
  });

  it('should resolve tool calls with the tool runner', async () => {
    const message = await anthropicHaikuToolRunner();
    expect(message.stop_reason).toBe('end_turn');
    expect(JSON.stringify(message.content)).toContain('25');
  });

  it('should write and read the prompt cache', async () => {
    const { first, second } = await anthropicHaikuPromptCaching();
    expect(first.cache_creation_input_tokens).toBeGreaterThan(0);
    expect(second.cache_read_input_tokens).toBeGreaterThan(0);
  });
});
