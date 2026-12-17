import { OpenAI } from 'openai';
import { Embeddings } from 'openai/resources/embeddings';

import { SapEmbeddings } from './embeddings.ts';

const mockCreate = vi.fn<any>().mockResolvedValue({
  data: [],
  model: '',
  usage: { prompt_tokens: 0, total_tokens: 0 }
});

vi.spyOn(Embeddings.prototype, 'create').mockImplementation(mockCreate as any);

const client = new OpenAI({ apiKey: 'test-api-key' });
const embeddings = new SapEmbeddings(client);

describe('SapEmbeddings', () => {
  describe('create', () => {
    it('does not throw when model is undefined', async () => {
      await expect(
        embeddings.create({ input: 'Hello, world!' })
      ).resolves.not.toThrow();
    });

    it('does not throw when model is a ModelConfig object', async () => {
      await expect(
        embeddings.create({
          input: 'Hello, world!',
          model: { modelName: 'text-embedding-3-small' }
        })
      ).resolves.not.toThrow();
    });

    it('does not throw when model is a DeploymentIdConfig object', async () => {
      await expect(
        embeddings.create({
          input: 'Hello, world!',
          model: { deploymentId: 'd1234' }
        })
      ).resolves.not.toThrow();
    });

    it('passes request options through', async () => {
      const controller = new AbortController();
      await embeddings.create(
        { input: 'Hello' },
        { signal: controller.signal }
      );
      expect(mockCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: undefined }),
        { signal: controller.signal }
      );
    });
  });
});
