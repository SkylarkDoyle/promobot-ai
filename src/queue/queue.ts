import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import type { MediaJobPayload } from '../types/media.js';

export interface JobQueue {
  enqueue(job: MediaJobPayload): Promise<void>;
  close(): Promise<void>;
}

export type JobProcessor = (job: MediaJobPayload) => Promise<void>;

export class MemoryJobQueue implements JobQueue {
  constructor(private readonly processor: JobProcessor) {}

  async enqueue(job: MediaJobPayload): Promise<void> {
    setImmediate(() => {
      this.processor(job).catch((err) => {
        console.error(`[MemoryJobQueue] Job ${job.type} failed for ${job.phone}:`, err);
      });
    });
  }

  async close(): Promise<void> {
    // Nothing to close
  }
}

const QUEUE_NAME = 'snap-to-post-media';

export class BullMQJobQueue implements JobQueue {
  private readonly queue: Queue<MediaJobPayload>;
  private readonly worker: Worker<MediaJobPayload>;

  constructor(redisUrl: string, processor: JobProcessor) {
    const connection = new Redis(redisUrl, { maxRetriesPerRequest: null });

    this.queue = new Queue<MediaJobPayload>(QUEUE_NAME, {
      connection,
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: 100,
        removeOnFail: 200,
      },
    });

    this.worker = new Worker<MediaJobPayload>(
      QUEUE_NAME,
      async (job: Job<MediaJobPayload>) => {
        await processor(job.data);
      },
      { connection: connection.duplicate(), concurrency: 2 }
    );

    this.worker.on('failed', (job, err) => {
      console.error(`[BullMQ] Job ${job?.id} (${job?.data.type}) failed:`, err);
    });
  }

  async enqueue(job: MediaJobPayload): Promise<void> {
    await this.queue.add(job.type, job);
  }

  async close(): Promise<void> {
    await this.worker.close();
    await this.queue.close();
  }
}

export function createJobQueue(redisUrl: string | undefined, processor: JobProcessor): JobQueue {
  return redisUrl ? new BullMQJobQueue(redisUrl, processor) : new MemoryJobQueue(processor);
}
