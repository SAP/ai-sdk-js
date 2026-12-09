import type {
  AIMessage,
  BaseMessage,
  FunctionMessage,
  HumanMessage,
  SystemMessage,
  ToolMessage
} from '@langchain/core/messages';

type SupportedMessage =
  | AIMessage
  | FunctionMessage
  | HumanMessage
  | SystemMessage
  | ToolMessage;

/**
 * Narrows a message by role without validating content, which the mappers normalize separately.
 * @typeParam T - The expected message type.
 * @param message - The message to narrow.
 * @param type - The expected message type.
 * @returns Whether the message has the expected type.
 * @internal
 */
export function isMessageOfType<T extends SupportedMessage['type']>(
  message: BaseMessage,
  type: T
): message is Extract<SupportedMessage, { type: T }> {
  return message.type === type;
}
