const axios = require('axios');
const pRetry = require('p-retry');
const pLimit = require('p-limit');
const config = require('../config');
const { createChildLogger } = require('./logger');

const logger = createChildLogger({ module: 'httpClient' });

/**
 * Rate limiter instance
 */
const rateLimiter = pLimit(config.httpClient.rateLimit.maxConcurrent);

/**
 * Default axios configuration
 */
const defaultConfig = {
  timeout: config.httpClient.timeout,
  headers: {
    'Content-Type': 'application/json',
    'User-Agent': 'nodejs-service-template/1.0.0'
  }
};

/**
 * Create axios instance with interceptors
 */
const createAxiosInstance = (instanceConfig = {}) => {
  const instance = axios.create({
    ...defaultConfig,
    ...instanceConfig
  });

  // Request interceptor for logging
  instance.interceptors.request.use(
    (config) => {
      const requestId = Math.random().toString(36).substring(7);
      config.metadata = { requestId, startTime: Date.now() };
      
      logger.debug('HTTP Request', {
        requestId,
        method: config.method?.toUpperCase(),
        url: config.url,
        headers: config.headers,
        timeout: config.timeout
      });
      
      return config;
    },
    (error) => {
      logger.error('HTTP Request Error', error);
      return Promise.reject(error);
    }
  );

  // Response interceptor for logging
  instance.interceptors.response.use(
    (response) => {
      const { requestId, startTime } = response.config.metadata || {};
      const duration = Date.now() - startTime;
      
      logger.debug('HTTP Response', {
        requestId,
        status: response.status,
        statusText: response.statusText,
        duration: `${duration}ms`,
        url: response.config.url,
        method: response.config.method?.toUpperCase()
      });
      
      return response;
    },
    (error) => {
      const { requestId, startTime } = error.config?.metadata || {};
      const duration = startTime ? Date.now() - startTime : undefined;
      
      logger.error('HTTP Response Error', {
        requestId,
        status: error.response?.status,
        statusText: error.response?.statusText,
        duration: duration ? `${duration}ms` : undefined,
        url: error.config?.url,
        method: error.config?.method?.toUpperCase(),
        message: error.message
      });
      
      return Promise.reject(error);
    }
  );

  return instance;
};

/**
 * Default axios instance
 */
const defaultInstance = createAxiosInstance();

/**
 * Execute HTTP request with retry logic and rate limiting
 * @param {Function} requestFn - Function that returns a promise
 * @param {Object} retryOptions - Retry configuration options
 * @returns {Promise} Request result
 */
const executeWithRetry = async (requestFn, retryOptions = {}) => {
  const options = {
    retries: config.httpClient.retry.retries,
    retryDelay: config.httpClient.retry.retryDelay,
    retryCondition: config.httpClient.retry.retryCondition,
    ...retryOptions
  };

  return rateLimiter(() => 
    pRetry(requestFn, {
      retries: options.retries,
      factor: 2,
      minTimeout: options.retryDelay,
      maxTimeout: options.retryDelay * 10,
      onFailedAttempt: (error) => {
        logger.warn('HTTP Request retry attempt', {
          attempt: error.attemptNumber,
          retriesLeft: error.retriesLeft,
          error: error.message
        });
      },
      retry: (error) => {
        if (typeof options.retryCondition === 'function') {
          return options.retryCondition(error);
        }
        return true;
      }
    })
  );
};

/**
 * HTTP client class with common request methods
 */
class HttpClient {
  constructor(baseURL, instanceConfig = {}) {
    this.instance = createAxiosInstance({
      baseURL,
      ...instanceConfig
    });
  }

  /**
   * Generic request method
   * @param {Object} config - Axios request configuration
   * @param {Object} retryOptions - Retry configuration
   * @returns {Promise} Response data
   */
  async request(config, retryOptions = {}) {
    return executeWithRetry(
      async () => {
        const response = await this.instance.request(config);
        return response.data;
      },
      retryOptions
    );
  }

  /**
   * GET request
   * @param {string} url - Request URL
   * @param {Object} config - Additional axios configuration
   * @param {Object} retryOptions - Retry configuration
   * @returns {Promise} Response data
   */
  async get(url, config = {}, retryOptions = {}) {
    return this.request({ method: 'GET', url, ...config }, retryOptions);
  }

  /**
   * POST request
   * @param {string} url - Request URL
   * @param {*} data - Request body data
   * @param {Object} config - Additional axios configuration
   * @param {Object} retryOptions - Retry configuration
   * @returns {Promise} Response data
   */
  async post(url, data, config = {}, retryOptions = {}) {
    return this.request({ method: 'POST', url, data, ...config }, retryOptions);
  }

  /**
   * PUT request
   * @param {string} url - Request URL
   * @param {*} data - Request body data
   * @param {Object} config - Additional axios configuration
   * @param {Object} retryOptions - Retry configuration
   * @returns {Promise} Response data
   */
  async put(url, data, config = {}, retryOptions = {}) {
    return this.request({ method: 'PUT', url, data, ...config }, retryOptions);
  }

  /**
   * PATCH request
   * @param {string} url - Request URL
   * @param {*} data - Request body data
   * @param {Object} config - Additional axios configuration
   * @param {Object} retryOptions - Retry configuration
   * @returns {Promise} Response data
   */
  async patch(url, data, config = {}, retryOptions = {}) {
    return this.request({ method: 'PATCH', url, data, ...config }, retryOptions);
  }

  /**
   * DELETE request
   * @param {string} url - Request URL
   * @param {Object} config - Additional axios configuration
   * @param {Object} retryOptions - Retry configuration
   * @returns {Promise} Response data
   */
  async delete(url, config = {}, retryOptions = {}) {
    return this.request({ method: 'DELETE', url, ...config }, retryOptions);
  }

  /**
   * HEAD request
   * @param {string} url - Request URL
   * @param {Object} config - Additional axios configuration
   * @param {Object} retryOptions - Retry configuration
   * @returns {Promise} Response headers
   */
  async head(url, config = {}, retryOptions = {}) {
    return executeWithRetry(
      async () => {
        const response = await this.instance.head(url, config);
        return response.headers;
      },
      retryOptions
    );
  }
}

/**
 * Default HTTP client functions using the default instance
 */
const httpClient = {
  /**
   * Create a new HTTP client instance
   * @param {string} baseURL - Base URL for the client
   * @param {Object} config - Additional axios configuration
   * @returns {HttpClient} New HTTP client instance
   */
  create: (baseURL, config = {}) => new HttpClient(baseURL, config),

  /**
   * GET request using default instance
   */
  get: async (url, config = {}, retryOptions = {}) => {
    return executeWithRetry(
      async () => {
        const response = await defaultInstance.get(url, config);
        return response.data;
      },
      retryOptions
    );
  },

  /**
   * POST request using default instance
   */
  post: async (url, data, config = {}, retryOptions = {}) => {
    return executeWithRetry(
      async () => {
        const response = await defaultInstance.post(url, data, config);
        return response.data;
      },
      retryOptions
    );
  },

  /**
   * PUT request using default instance
   */
  put: async (url, data, config = {}, retryOptions = {}) => {
    return executeWithRetry(
      async () => {
        const response = await defaultInstance.put(url, data, config);
        return response.data;
      },
      retryOptions
    );
  },

  /**
   * PATCH request using default instance
   */
  patch: async (url, data, config = {}, retryOptions = {}) => {
    return executeWithRetry(
      async () => {
        const response = await defaultInstance.patch(url, data, config);
        return response.data;
      },
      retryOptions
    );
  },

  /**
   * DELETE request using default instance
   */
  delete: async (url, config = {}, retryOptions = {}) => {
    return executeWithRetry(
      async () => {
        const response = await defaultInstance.delete(url, config);
        return response.data;
      },
      retryOptions
    );
  },

  /**
   * HEAD request using default instance
   */
  head: async (url, config = {}, retryOptions = {}) => {
    return executeWithRetry(
      async () => {
        const response = await defaultInstance.head(url, config);
        return response.headers;
      },
      retryOptions
    );
  },

  /**
   * Make multiple concurrent requests with rate limiting
   * @param {Array} requests - Array of request configurations
   * @param {Object} options - Options for concurrent requests
   * @returns {Promise<Array>} Array of results
   */
  concurrent: async (requests, options = {}) => {
    const { 
      maxConcurrent = config.httpClient.rateLimit.maxConcurrent,
      failFast = false,
      retryOptions = {}
    } = options;

    const limiter = pLimit(maxConcurrent);
    
    const requestPromises = requests.map(requestConfig => 
      limiter(() => executeWithRetry(
        async () => {
          const response = await defaultInstance.request(requestConfig);
          return response.data;
        },
        retryOptions
      ))
    );

    if (failFast) {
      return Promise.all(requestPromises);
    } else {
      return Promise.allSettled(requestPromises);
    }
  },

  /**
   * Download file with progress tracking
   * @param {string} url - File URL
   * @param {Function} onProgress - Progress callback
   * @param {Object} config - Additional axios configuration
   * @returns {Promise} Response data
   */
  download: async (url, onProgress, config = {}) => {
    return executeWithRetry(async () => {
      const response = await defaultInstance.get(url, {
        responseType: 'stream',
        onDownloadProgress: onProgress,
        ...config
      });
      return response.data;
    });
  },

  /**
   * Upload file with progress tracking
   * @param {string} url - Upload URL
   * @param {FormData} formData - Form data with file
   * @param {Function} onProgress - Progress callback
   * @param {Object} config - Additional axios configuration
   * @returns {Promise} Response data
   */
  upload: async (url, formData, onProgress, config = {}) => {
    return executeWithRetry(async () => {
      const response = await defaultInstance.post(url, formData, {
        headers: {
          'Content-Type': 'multipart/form-data'
        },
        onUploadProgress: onProgress,
        ...config
      });
      return response.data;
    });
  }
};

module.exports = {
  httpClient,
  HttpClient,
  createAxiosInstance,
  executeWithRetry
};