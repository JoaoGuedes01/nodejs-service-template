const config = require('./config');
const { info, error } = require('./utils/logger');

/**
 * Bootstrap function to initialize the application
 */
const bootstrap = async () => {
  try {
    info('Starting Node.js Service Template', {
      environment: config.NODE_ENV,
      port: config.PORT,
      logLevel: config.LOG_LEVEL
    });

    // Initialize cache connection
    info('Initializing cache connection...');
    const { connect: connectCache } = require('./utils/cache');
    await connectCache();
    info('Cache connection established');

    // Initialize database connection
    info('Initializing database connection...');
    const { initDatabase } = require('./loaders/database');
    const { sequelize, models } = await initDatabase({
      sync: config.isDevelopment(), // Auto-sync in development
      alter: config.isDevelopment() // Auto-alter in development
    });
    info('Database connection established', {
      dialect: sequelize.getDialect(),
      database: sequelize.getDatabaseName(),
      modelsCount: Object.keys(models).length
    });

    // Initialize Express application
    info('Initializing Express application...');
    const { initExpress, startServer } = require('./loaders/express');
    const app = await initExpress();
    info('Express application initialized');

    // Start HTTP server
    info('Starting HTTP server...');
    const server = await startServer(app, config.PORT);
    info('HTTP server started successfully', {
      port: config.PORT,
      environment: config.NODE_ENV,
      apiPrefix: config.api.prefix,
      swaggerEnabled: config.swagger.enabled,
      healthCheckEnabled: config.healthCheck.enabled
    });

    // Log important endpoints
    const endpoints = [
      `http://localhost:${config.PORT}${config.api.prefix}/users`,
      `http://localhost:${config.PORT}${config.healthCheck.path}`,
    ];

    if (config.swagger.enabled) {
      endpoints.push(`http://localhost:${config.PORT}${config.swagger.path}`);
    }

    info('Service is ready!', {
      endpoints: endpoints
    });

    return { app, server, sequelize, models };

  } catch (err) {
    error('Failed to start the application', err);
    process.exit(1);
  }
};

// Start the application if this file is run directly
if (require.main === module) {
  bootstrap();
}

module.exports = { bootstrap };