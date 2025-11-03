const redis = require('redis');
const { promisify } = require('util');
const config = require('../config');
const { createChildLogger } = require('./logger');

const logger = createChildLogger({ module: 'cache' });

/**
 * In-memory cache implementation for development/testing
 */
class MemoryCache {
  constructor() {
    this.cache = new Map();
    this.timers = new Map();
  }

  async connect() {
    logger.info('Using in-memory cache');
    return Promise.resolve();
  }

  async disconnect() {
    this.cache.clear();
    this.timers.forEach(timer => clearTimeout(timer));
    this.timers.clear();
    return Promise.resolve();
  }

  async get(key) {
    const value = this.cache.get(key);
    return value ? JSON.parse(value) : null;
  }

  async set(key, value, ttl = config.redis.defaultTTL) {
    const serializedValue = JSON.stringify(value);
    this.cache.set(key, serializedValue);
    
    // Clear existing timer
    if (this.timers.has(key)) {
      clearTimeout(this.timers.get(key));
    }
    
    // Set expiration timer
    const timer = setTimeout(() => {
      this.cache.delete(key);
      this.timers.delete(key);
    }, ttl * 1000);
    
    this.timers.set(key, timer);
    return Promise.resolve('OK');
  }

  async del(key) {
    if (this.timers.has(key)) {
      clearTimeout(this.timers.get(key));
      this.timers.delete(key);
    }
    return this.cache.delete(key) ? 1 : 0;
  }

  async exists(key) {
    return this.cache.has(key) ? 1 : 0;
  }

  async expire(key, ttl) {
    if (!this.cache.has(key)) return 0;
    
    if (this.timers.has(key)) {
      clearTimeout(this.timers.get(key));
    }
    
    const timer = setTimeout(() => {
      this.cache.delete(key);
      this.timers.delete(key);
    }, ttl * 1000);
    
    this.timers.set(key, timer);
    return 1;
  }

  async flushall() {
    this.cache.clear();
    this.timers.forEach(timer => clearTimeout(timer));
    this.timers.clear();
    return Promise.resolve('OK');
  }

  async keys(pattern) {
    if (pattern === '*') {
      return Array.from(this.cache.keys());
    }
    
    // Simple pattern matching for asterisk
    const regex = new RegExp(pattern.replace(/\*/g, '.*'));
    return Array.from(this.cache.keys()).filter(key => regex.test(key));
  }
}

/**
 * Redis cache implementation for production
 */
class RedisCache {
  constructor() {
    this.client = null;
    this.connected = false;
  }

  async connect() {
    try {
      this.client = redis.createClient({
        host: config.redis.host,
        port: config.redis.port,
        password: config.redis.password,
        db: config.redis.db,
        retry_strategy: (options) => {
          if (options.error && options.error.code === 'ECONNREFUSED') {
            logger.error('Redis connection refused');
            return new Error('Redis connection refused');
          }
          if (options.total_retry_time > 1000 * 60 * 60) {
            logger.error('Redis retry time exhausted');
            return new Error('Retry time exhausted');
          }
          if (options.attempt > 10) {
            logger.error('Redis maximum retry attempts reached');
            return undefined;
          }
          return Math.min(options.attempt * 100, 3000);
        }
      });

      this.client.on('error', (err) => {
        logger.error('Redis error', err);
      });

      this.client.on('connect', () => {
        logger.info('Connected to Redis');
        this.connected = true;
      });

      this.client.on('disconnect', () => {
        logger.warn('Disconnected from Redis');
        this.connected = false;
      });

      await new Promise((resolve, reject) => {
        this.client.on('ready', resolve);
        this.client.on('error', reject);
      });

    } catch (error) {
      logger.error('Failed to connect to Redis', error);
      throw error;
    }
  }

  async disconnect() {
    if (this.client) {
      await this.client.quit();
      this.connected = false;
    }
  }

  _addKeyPrefix(key) {
    return `${config.redis.keyPrefix}${key}`;
  }

  _removeKeyPrefix(key) {
    return key.replace(config.redis.keyPrefix, '');
  }

  async get(key) {
    try {
      const value = await this.client.get(this._addKeyPrefix(key));
      return value ? JSON.parse(value) : null;
    } catch (error) {
      logger.error('Cache get error', { key, error });
      return null;
    }
  }

  async set(key, value, ttl = config.redis.defaultTTL) {
    try {
      const serializedValue = JSON.stringify(value);
      const prefixedKey = this._addKeyPrefix(key);
      
      if (ttl > 0) {
        return await this.client.setex(prefixedKey, ttl, serializedValue);
      } else {
        return await this.client.set(prefixedKey, serializedValue);
      }
    } catch (error) {
      logger.error('Cache set error', { key, error });
      throw error;
    }
  }

  async del(key) {
    try {
      return await this.client.del(this._addKeyPrefix(key));
    } catch (error) {
      logger.error('Cache delete error', { key, error });
      return 0;
    }
  }

  async exists(key) {
    try {
      return await this.client.exists(this._addKeyPrefix(key));
    } catch (error) {
      logger.error('Cache exists error', { key, error });
      return 0;
    }
  }

  async expire(key, ttl) {
    try {
      return await this.client.expire(this._addKeyPrefix(key), ttl);
    } catch (error) {
      logger.error('Cache expire error', { key, error });
      return 0;
    }
  }

  async flushall() {
    try {
      return await this.client.flushall();
    } catch (error) {
      logger.error('Cache flush error', error);
      throw error;
    }
  }

  async keys(pattern = '*') {
    try {
      const prefixedPattern = this._addKeyPrefix(pattern);
      const keys = await this.client.keys(prefixedPattern);
      return keys.map(key => this._removeKeyPrefix(key));
    } catch (error) {
      logger.error('Cache keys error', { pattern, error });
      return [];
    }
  }
}

/**
 * Cache factory to create appropriate cache instance
 */
const createCache = () => {
  if (config.NODE_ENV === 'test' || !config.redis.host) {
    return new MemoryCache();
  }
  return new RedisCache();
};

// Create cache instance
const cache = createCache();

/**
 * Decorator function for caching method results
 * @param {string} keyGenerator - Function to generate cache key or string template
 * @param {number} ttl - Time to live in seconds
 * @returns {Function} Decorator function
 */
const cacheResult = (keyGenerator, ttl = config.redis.defaultTTL) => {
  return (target, propertyName, descriptor) => {
    const method = descriptor.value;
    
    descriptor.value = async function(...args) {
      let cacheKey;
      
      if (typeof keyGenerator === 'function') {
        cacheKey = keyGenerator(...args);
      } else {
        // Simple template replacement
        cacheKey = keyGenerator;
        args.forEach((arg, index) => {
          cacheKey = cacheKey.replace(`{${index}}`, arg);
        });
      }
      
      // Try to get from cache
      try {
        const cachedResult = await cache.get(cacheKey);
        if (cachedResult !== null) {
          logger.debug('Cache hit', { key: cacheKey });
          return cachedResult;
        }
      } catch (error) {
        logger.warn('Cache get failed, proceeding with method execution', { key: cacheKey, error });
      }
      
      // Execute method and cache result
      const result = await method.apply(this, args);
      
      try {
        await cache.set(cacheKey, result, ttl);
        logger.debug('Cache set', { key: cacheKey, ttl });
      } catch (error) {
        logger.warn('Cache set failed', { key: cacheKey, error });
      }
      
      return result;
    };
  };
};

/**
 * High-level cache operations
 */
const cacheOperations = {
  /**
   * Get value with automatic JSON parsing
   */
  async get(key) {
    return await cache.get(key);
  },

  /**
   * Set value with automatic JSON serialization
   */
  async set(key, value, ttl) {
    return await cache.set(key, value, ttl);
  },

  /**
   * Delete key
   */
  async del(key) {
    return await cache.del(key);
  },

  /**
   * Check if key exists
   */
  async exists(key) {
    const result = await cache.exists(key);
    return result === 1;
  },

  /**
   * Set expiration for key
   */
  async expire(key, ttl) {
    return await cache.expire(key, ttl);
  },

  /**
   * Get or set pattern - execute function if key doesn't exist
   */
  async getOrSet(key, fn, ttl = config.redis.defaultTTL) {
    try {
      const cachedValue = await cache.get(key);
      if (cachedValue !== null) {
        return cachedValue;
      }
    } catch (error) {
      logger.warn('Cache get failed in getOrSet', { key, error });
    }

    const value = await fn();
    
    try {
      await cache.set(key, value, ttl);
    } catch (error) {
      logger.warn('Cache set failed in getOrSet', { key, error });
    }
    
    return value;
  },

  /**
   * Increment a numeric value
   */
  async increment(key, amount = 1, ttl) {
    const current = await cache.get(key) || 0;
    const newValue = current + amount;
    await cache.set(key, newValue, ttl);
    return newValue;
  },

  /**
   * Get multiple keys
   */
  async mget(keys) {
    const promises = keys.map(key => cache.get(key));
    return await Promise.all(promises);
  },

  /**
   * Set multiple keys
   */
  async mset(keyValuePairs, ttl) {
    const promises = Object.entries(keyValuePairs).map(([key, value]) => 
      cache.set(key, value, ttl)
    );
    return await Promise.all(promises);
  },

  /**
   * Clear all cache
   */
  async clear() {
    return await cache.flushall();
  },

  /**
   * Get all keys matching pattern
   */
  async keys(pattern = '*') {
    return await cache.keys(pattern);
  }
};

module.exports = {
  cache,
  cacheOperations,
  cacheResult,
  connect: () => cache.connect(),
  disconnect: () => cache.disconnect()
};