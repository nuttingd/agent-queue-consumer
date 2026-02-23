import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    'adapters/sqs/index': 'src/adapters/sqs/index.ts',
    'testing/index': 'src/testing/index.ts',
    'adapters/rabbitmq/index': 'src/adapters/rabbitmq/index.ts',
    'adapters/bullmq/index': 'src/adapters/bullmq/index.ts',
    'adapters/gcp-pubsub/index': 'src/adapters/gcp-pubsub/index.ts',
    'adapters/azure-service-bus/index': 'src/adapters/azure-service-bus/index.ts',
    'backends/openai/index': 'src/backends/openai-agent-backend.ts',
  },
  format: ['esm', 'cjs'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  outDir: 'dist',
});
