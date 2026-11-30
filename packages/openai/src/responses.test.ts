import { OpenAI } from 'openai';
import { Responses } from 'openai/resources/responses/responses';

import { SapResponses } from './responses.ts';

const mockCreate = vi.fn<any>().mockResolvedValue({ output: [] });
const mockParse = vi.fn<any>().mockResolvedValue({ output: [] });

vi.spyOn(Responses.prototype, 'create').mockImplementation(mockCreate as any);
vi.spyOn(Responses.prototype, 'parse').mockImplementation(mockParse as any);

const client = new OpenAI({ apiKey: 'test-api-key' });
const responses = new SapResponses(client);

describe('SapResponses', () => {
  describe('create', () => {
    it('does not throw when model is undefined', async () => {
      await expect(responses.create({ input: 'Hello' })).resolves.not.toThrow();
    });

    it('does not throw when model is a ModelConfig object', async () => {
      await expect(
        responses.create({
          input: 'Hello',
          model: { modelName: 'gpt-4o', modelVersion: '2024-11-20' }
        })
      ).resolves.not.toThrow();
    });

    it('does not throw when model is a DeploymentIdConfig object', async () => {
      await expect(
        responses.create({
          input: 'Hello',
          model: { deploymentId: 'd1234' }
        })
      ).resolves.not.toThrow();
    });

    it('passes request options through', async () => {
      const controller = new AbortController();
      await responses.create({ input: 'Hello' }, { signal: controller.signal });
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ input: 'Hello' }),
        { signal: controller.signal }
      );
      expect(mockCreate).toHaveBeenCalledWith(
        expect.not.objectContaining({ model: expect.anything() }),
        { signal: controller.signal }
      );
    });
  });

  describe('parse', () => {
    it('does not throw when model is undefined', async () => {
      await expect(responses.parse({ input: 'Hello' })).resolves.not.toThrow();
    });

    it('does not throw when model is a ModelConfig object', async () => {
      await expect(
        responses.parse({
          input: 'Hello',
          model: { modelName: 'gpt-4o', modelVersion: '2024-11-20' }
        })
      ).resolves.not.toThrow();
    });

    it('does not throw when model is a DeploymentIdConfig object', async () => {
      await expect(
        responses.parse({
          input: 'Hello',
          model: { deploymentId: 'd1234' }
        })
      ).resolves.not.toThrow();
    });

    it('passes request options through', async () => {
      const controller = new AbortController();
      await responses.parse({ input: 'Hello' }, { signal: controller.signal });
      expect(mockParse).toHaveBeenCalledWith(
        expect.objectContaining({ model: undefined }),
        { signal: controller.signal }
      );
    });
  });
});
