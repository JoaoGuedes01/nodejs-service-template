const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { httpLogger, createChildLogger } = require('../utils/logger');

const logger = createChildLogger({ module: 'express' });

/**
 * Create rate limiter middleware
 * @returns {Function} Rate limiter middleware
 */
const createRateLimiter = () => {
  const limiter = rateLimit({
    windowMs: config.api.rateLimit.windowMs,
    max: config.api.rateLimit.max,
    message: config.api.rateLimit.message,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      logger.warn('Rate limit exceeded', {
        ip: req.ip,
        url: req.url,
        userAgent: req.get('User-Agent')
      });
      res.status(429).json(config.api.rateLimit.message);
    }
  });

  return limiter;
};

/**
 * Error handling middleware
 * @param {Error} err - Error object
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const errorHandler = (err, req, res, next) => {
  logger.error('Express error handler', {
    error: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });

  // Default error status
  let status = 500;
  let message = 'Internal Server Error';

  // Handle specific error types
  if (err.name === 'ValidationError') {
    status = 400;
    message = 'Validation Error';
  } else if (err.name === 'UnauthorizedError') {
    status = 401;
    message = 'Unauthorized';
  } else if (err.name === 'ForbiddenError') {
    status = 403;
    message = 'Forbidden';
  } else if (err.name === 'NotFoundError') {
    status = 404;
    message = 'Not Found';
  } else if (err.status) {
    status = err.status;
    message = err.message;
  }

  // Don't expose internal errors in production
  if (config.isProduction() && status === 500) {
    message = 'Internal Server Error';
  }

  res.status(status).json({
    error: message,
    ...(config.isDevelopment() && { stack: err.stack })
  });
};

/**
 * 404 handler middleware
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
const notFoundHandler = (req, res) => {
  logger.warn('Route not found', {
    url: req.url,
    method: req.method,
    ip: req.ip,
    userAgent: req.get('User-Agent')
  });

  res.status(404).json({
    error: 'Route not found',
    message: `Cannot ${req.method} ${req.url}`
  });
};

/**
 * Request timeout middleware
 * @param {number} timeout - Timeout in milliseconds
 * @returns {Function} Timeout middleware
 */
const requestTimeout = (timeout = 30000) => {
  return (req, res, next) => {
    const timer = setTimeout(() => {
      if (!res.headersSent) {
        logger.warn('Request timeout', {
          url: req.url,
          method: req.method,
          timeout: `${timeout}ms`
        });
        res.status(408).json({
          error: 'Request Timeout',
          message: 'Request took too long to process'
        });
      }
    }, timeout);

    res.on('finish', () => {
      clearTimeout(timer);
    });

    next();
  };
};

/**
 * Request ID middleware
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const requestId = (req, res, next) => {
  const id = require('uuid').v4();
  req.id = id;
  res.set('X-Request-ID', id);
  next();
};

/**
 * Security headers middleware
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 * @param {Function} next - Express next function
 */
const securityHeaders = (req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'X-XSS-Protection': '1; mode=block',
    'Referrer-Policy': 'strict-origin-when-cross-origin'
  });
  next();
};

/**
 * Health check route
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
const healthCheck = async (req, res) => {
  try {
    const { getHealthStatus } = require('./database');
    const { cache } = require('../utils/cache');
    
    const health = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: config.NODE_ENV,
      version: process.env.npm_package_version || '1.0.0',
      services: {}
    };

    // Check database health
    try {
      const dbHealth = await getHealthStatus();
      health.services.database = dbHealth;
    } catch (error) {
      health.services.database = {
        status: 'unhealthy',
        message: 'Database health check failed'
      };
      health.status = 'degraded';
    }

    // Check cache health
    try {
      await cache.set('health_check', Date.now(), 5);
      await cache.get('health_check');
      health.services.cache = {
        status: 'healthy',
        message: 'Cache is responding'
      };
    } catch (error) {
      health.services.cache = {
        status: 'unhealthy',
        message: 'Cache health check failed'
      };
      health.status = 'degraded';
    }

    // Set overall status
    const hasUnhealthyService = Object.values(health.services)
      .some(service => service.status === 'unhealthy');
    
    if (hasUnhealthyService) {
      health.status = 'unhealthy';
    }

    const statusCode = health.status === 'healthy' ? 200 : 503;
    res.status(statusCode).json(health);
  } catch (error) {
    logger.error('Health check failed', error);
    res.status(503).json({
      status: 'unhealthy',
      message: 'Health check failed',
      timestamp: new Date().toISOString()
    });
  }
};

/**
 * Load routes from routes directory
 * @param {Object} app - Express application
 * @param {string} routesPath - Path to routes directory
 */
const loadRoutes = (app, routesPath = require('path').join(__dirname, '../routes')) => {
  const fs = require('fs');
  const path = require('path');

  if (!fs.existsSync(routesPath)) {
    logger.warn('Routes directory not found', { path: routesPath });
    return;
  }

  const routeFiles = fs.readdirSync(routesPath)
    .filter(file => 
      file.indexOf('.') !== 0 && 
      file !== 'index.js' && 
      file.slice(-3) === '.js'
    );

  routeFiles.forEach(file => {
    try {
      const routePath = path.join(routesPath, file);
      const routeModule = require(routePath);
      
      if (typeof routeModule === 'function') {
        const routeName = path.basename(file, '.js');
        app.use(`${config.api.prefix}/${routeName}`, routeModule);
        logger.debug('Route loaded', { name: routeName, file });
      }
    } catch (error) {
      logger.error('Error loading route', { file, error: error.message });
    }
  });

  logger.info('Routes loaded successfully', { count: routeFiles.length });
};

/**
 * Initialize Express application
 * @param {Object} options - Initialization options
 * @returns {Object} Express application instance
 */
const initExpress = async (options = {}) => {
  const {
    enableSwagger = config.swagger.enabled,
    enableHealthCheck = config.healthCheck.enabled,
    customMiddleware = [],
    routesPath
  } = options;

  const app = express();

  try {
    // Trust proxy for rate limiting and IP detection
    app.set('trust proxy', 1);

    // Request ID middleware (first)
    app.use(requestId);

    // Security middleware
    if (config.security.helmet.enabled) {
      app.use(helmet());
    }
    app.use(securityHeaders);

    // CORS middleware
    app.use(cors(config.security.cors));

    // Compression middleware
    app.use(compression());

    // Request timeout
    app.use(requestTimeout());

    // Body parsing middleware
    app.use(express.json({ limit: '10mb' }));
    app.use(express.urlencoded({ extended: true, limit: '10mb' }));

    // HTTP request logging
    app.use(httpLogger);

    // Rate limiting
    app.use(createRateLimiter());

    // Health check endpoint
    if (enableHealthCheck) {
      app.get(config.healthCheck.path, healthCheck);
      logger.info('Health check endpoint enabled', { path: config.healthCheck.path });
    }

    // Swagger documentation
    if (enableSwagger) {
      const swaggerUi = require('swagger-ui-express');
      const swaggerJsDoc = require('swagger-jsdoc');
      
      const swaggerOptions = {
        definition: {
          openapi: '3.0.0',
          info: {
            title: config.swagger.title,
            description: config.swagger.description,
            version: config.swagger.version
          },
          servers: [
            {
              url: `http://localhost:${config.PORT}${config.api.prefix}`,
              description: 'Development server'
            }
          ]
        },
        apis: [
          require('path').join(__dirname, '../routes/*.js'),
          require('path').join(__dirname, '../controllers/*.js')
        ]
      };

      const swaggerDocs = swaggerJsDoc(swaggerOptions);
      app.use(config.swagger.path, swaggerUi.serve, swaggerUi.setup(swaggerDocs, {
        explorer: true,
        customCss: '.swagger-ui .topbar { display: none }'
      }));
      
      logger.info('Swagger documentation enabled', { path: config.swagger.path });
    }

    // Custom middleware
    customMiddleware.forEach(middleware => {
      app.use(middleware);
    });

    // Load API routes
    loadRoutes(app, routesPath);

    // 404 handler
    app.use(notFoundHandler);

    // Error handler (must be last)
    app.use(errorHandler);

    logger.info('Express application initialized successfully');
    return app;

  } catch (error) {
    logger.error('Express initialization failed', error);
    throw error;
  }
};

/**
 * Start Express server
 * @param {Object} app - Express application
 * @param {number} port - Port number
 * @returns {Promise<Object>} HTTP server instance
 */
const startServer = async (app, port = config.PORT) => {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, (err) => {
      if (err) {
        logger.error('Failed to start server', err);
        reject(err);
      } else {
        logger.info('Server started successfully', { 
          port, 
          environment: config.NODE_ENV,
          apiPrefix: config.api.prefix
        });
        resolve(server);
      }
    });

    // Graceful shutdown
    const gracefulShutdown = async (signal) => {
      logger.info('Received shutdown signal', { signal });
      
      server.close(async () => {
        logger.info('HTTP server closed');
        
        try {
          // Close database connection
          const { closeDatabase } = require('./database');
          await closeDatabase();
          
          // Close cache connection
          const { disconnect } = require('../utils/cache');
          await disconnect();
          
          logger.info('Graceful shutdown completed');
          process.exit(0);
        } catch (error) {
          logger.error('Error during graceful shutdown', error);
          process.exit(1);
        }
      });
    };

    process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
    process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  });
};

module.exports = {
  initExpress,
  startServer,
  loadRoutes,
  middleware: {
    errorHandler,
    notFoundHandler,
    requestTimeout,
    requestId,
    securityHeaders,
    createRateLimiter
  },
  healthCheck
};