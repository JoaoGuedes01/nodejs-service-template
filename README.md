# Node.js Service Template

A complete and well-structured Node.js service template with best practices, featuring logger, rate limiter, Swagger documentation, database integration, caching strategies, and functional programming patterns.

## Features

- 🚀 **Express.js** - Fast, unopinionated web framework
- 📝 **Winston Logger** - Configurable logging with daily rotation
- 🔒 **Security Middleware** - Helmet, CORS, rate limiting
- 📊 **Swagger/OpenAPI** - Interactive API documentation
- 🗄️ **Sequelize ORM** - Database integration with PostgreSQL support
- 🚀 **Redis Cache** - Pluggable caching strategies with fallback to in-memory
- 🌐 **HTTP Client** - Rate-limited HTTP client with retry logic
- ⚡ **Async/Await** - Modern asynchronous patterns
- 🧪 **Jest Testing** - Comprehensive test suite
- 📋 **ESLint** - Code quality and consistency
- 🔧 **Environment Configuration** - Flexible configuration management
- 💾 **Health Checks** - Service monitoring endpoints
- 🔄 **Graceful Shutdown** - Proper cleanup on termination

## Project Structure

```
src/
├── config/           # Configuration management
├── controllers/      # Request handlers
├── loaders/         # Application initialization
├── middleware/      # Express middleware
├── models/          # Database models
├── routes/          # API routes
├── utils/           # Utility functions
└── index.js         # Application entry point
```

## Quick Start

### Prerequisites

- Node.js >= 18.0.0
- npm >= 8.0.0
- PostgreSQL (optional, uses in-memory fallback)
- Redis (optional, uses in-memory fallback)

### Installation

1. Clone the repository:
```bash
git clone https://github.com/JoaoGuedes01/nodejs-service-template.git
cd nodejs-service-template
```

2. Install dependencies:
```bash
npm install
```

3. Create environment configuration:
```bash
cp .env.example .env
```

4. Update environment variables in `.env` file according to your setup.

5. Start the development server:
```bash
npm run dev
```

The service will be available at:
- API: http://localhost:3000/api/v1
- Health Check: http://localhost:3000/health
- Swagger Documentation: http://localhost:3000/api-docs

## Configuration

The application uses environment variables for configuration. All settings are defined in `src/config/index.js` with validation using Joi.

### Key Environment Variables

```bash
# Application
NODE_ENV=development
PORT=3000
LOG_LEVEL=debug

# Database
DB_HOST=localhost
DB_PORT=5432
DB_NAME=nodejs_service
DB_USER=postgres
DB_PASSWORD=password

# Redis
REDIS_HOST=localhost
REDIS_PORT=6379
REDIS_PASSWORD=

# API
API_PREFIX=/api/v1
API_RATE_LIMIT_WINDOW=900000
API_RATE_LIMIT_MAX=100
```

See `.env.example` for the complete list of available configuration options.

## Scripts

- `npm start` - Start production server
- `npm run dev` - Start development server with auto-reload
- `npm test` - Run test suite
- `npm run test:watch` - Run tests in watch mode
- `npm run test:coverage` - Run tests with coverage report
- `npm run lint` - Run ESLint
- `npm run lint:fix` - Fix ESLint issues automatically

## API Documentation

The service includes comprehensive API documentation using Swagger/OpenAPI 3.0. When the service is running, visit:

http://localhost:3000/api-docs

### Example API Endpoints

- `GET /api/v1/users` - List users with pagination and search
- `POST /api/v1/users` - Create a new user
- `GET /api/v1/users/:id` - Get user by ID
- `PUT /api/v1/users/:id` - Update user
- `DELETE /api/v1/users/:id` - Delete user
- `GET /health` - Health check endpoint

## Architecture

### Functional Programming

The codebase follows functional programming principles:
- Pure functions where possible
- Immutable data structures
- Function composition
- Avoiding classes in favor of functions
- Async/await for asynchronous operations

### Loaders Pattern

The application uses the loaders pattern for initialization:
1. **Cache Loader** - Initialize Redis/in-memory cache
2. **Database Loader** - Connect to database and load models
3. **Express Loader** - Setup Express app and middleware

### Error Handling

Centralized error handling with:
- Custom error classes
- Express error middleware
- Structured error responses
- Comprehensive logging

### Caching Strategy

Pluggable caching with automatic fallback:
- Redis for production
- In-memory cache for development/testing
- Cache decorators for method results
- TTL and invalidation strategies

## Database

### Models

Models are defined using Sequelize with:
- UUID primary keys
- Automatic timestamps
- Data validation
- Associations
- Hooks for logging
- Instance and class methods

### Migrations

To create and run migrations:

```bash
# Install Sequelize CLI
npm install -g sequelize-cli

# Create migration
npx sequelize-cli migration:generate --name create-users

# Run migrations
npx sequelize-cli db:migrate
```

## Testing

The project includes comprehensive testing with Jest:

```bash
# Run all tests
npm test

# Run tests in watch mode
npm run test:watch

# Generate coverage report
npm run test:coverage
```

### Test Structure

- `tests/setup.js` - Test configuration and utilities
- `tests/controllers/` - Controller tests
- `tests/utils/` - Utility function tests
- `tests/integration/` - Integration tests

## HTTP Client

The service includes a robust HTTP client with:
- Rate limiting
- Retry logic with exponential backoff
- Request/response logging
- Timeout handling
- Concurrent request management

```javascript
const { httpClient } = require('./src/utils/httpClient');

// Simple GET request
const data = await httpClient.get('https://api.example.com/data');

// POST with retry options
const result = await httpClient.post(
  'https://api.example.com/users',
  userData,
  {},
  { retries: 5, retryDelay: 2000 }
);
```

## Logging

Winston-based logging with:
- Configurable log levels
- Daily log rotation in production
- Structured JSON logging
- HTTP request logging middleware
- Child loggers with context

```javascript
const { logger } = require('./src/utils/logger');

logger.info('User created', { userId: '123', email: 'user@example.com' });
logger.error('Database error', new Error('Connection failed'));
```

## Cache Usage

Simple caching interface with Redis/in-memory fallback:

```javascript
const { cacheOperations } = require('./src/utils/cache');

// Set value with TTL
await cacheOperations.set('user:123', userData, 3600);

// Get value
const userData = await cacheOperations.get('user:123');

// Get or set pattern
const result = await cacheOperations.getOrSet(
  'expensive:operation',
  async () => await expensiveOperation(),
  1800
);
```

## Production Deployment

### Docker

Create a `Dockerfile`:

```dockerfile
FROM node:18-alpine

WORKDIR /app
COPY package*.json ./
RUN npm ci --only=production

COPY src/ ./src/
EXPOSE 3000

USER node
CMD ["npm", "start"]
```

### Environment Variables

For production, ensure you set:
- `NODE_ENV=production`
- Database connection details
- Redis connection details
- Security settings (CORS origins, etc.)

### Health Checks

The service includes health check endpoints for monitoring:
- Database connectivity
- Cache connectivity
- Service uptime and version

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests for new functionality
5. Run the test suite
6. Submit a pull request

## License

This project is licensed under the ISC License - see the [LICENSE](LICENSE) file for details.

## Features Checklist

- ✅ Express.js server with security middleware
- ✅ Winston logging with rotation
- ✅ Rate limiting for HTTP requests
- ✅ Swagger/OpenAPI documentation
- ✅ Sequelize database integration
- ✅ Redis caching with fallback
- ✅ HTTP client with retry logic
- ✅ Environment configuration
- ✅ Health check endpoints
- ✅ Functional programming patterns
- ✅ Comprehensive test suite
- ✅ ESLint configuration
- ✅ Graceful shutdown handling
- ✅ Error handling middleware
- ✅ Request ID tracking
- ✅ CORS and security headers
