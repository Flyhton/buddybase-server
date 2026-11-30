declare module 'ioredis-mock' {
  import type Redis from 'ioredis';
  const RedisMock: new (options?: Record<string, unknown>) => Redis;
  export default RedisMock;
}
