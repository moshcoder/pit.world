import { describe, expect, test } from 'bun:test'
import { configFromEnv } from '../src/config.ts'

describe('index path by role', () => {
  test('publish keeps the configured SQLite path', () => {
    expect(configFromEnv({ CRAWL_ROLES: 'publish', CRAWL_INDEX_PATH: '/data/index.db' }).indexPath).toBe('/data/index.db')
    expect(configFromEnv({}).indexPath).toBe('./data/index.db')
  })

  test('a process without the publish role never opens an index file', () => {
    expect(configFromEnv({ CRAWL_ROLES: 'site,page,render', CRAWL_INDEX_PATH: '/data/index.db' }).indexPath).toBe(':memory:')
    expect(configFromEnv({ CRAWL_ROLES: 'page' }).indexPath).toBe(':memory:')
  })
})
