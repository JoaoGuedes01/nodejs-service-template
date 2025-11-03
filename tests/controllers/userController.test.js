const request = require('supertest');
const { bootstrap } = require('../../src/index');

describe('User Controller', () => {
  let app;
  let server;

  beforeAll(async () => {
    const result = await bootstrap();
    app = result.app;
    server = result.server;
  });

  afterAll(async () => {
    if (server) {
      server.close();
    }
  });

  describe('GET /api/v1/users', () => {
    it('should return list of users', async () => {
      const response = await request(app)
        .get('/api/v1/users')
        .expect(200);

      expect(response.body).toHaveProperty('users');
      expect(response.body).toHaveProperty('pagination');
      expect(Array.isArray(response.body.users)).toBe(true);
    });

    it('should support pagination', async () => {
      const response = await request(app)
        .get('/api/v1/users?page=1&limit=5')
        .expect(200);

      expect(response.body.pagination.page).toBe(1);
      expect(response.body.pagination.limit).toBe(5);
    });

    it('should support search', async () => {
      const response = await request(app)
        .get('/api/v1/users?search=admin')
        .expect(200);

      expect(response.body).toHaveProperty('users');
    });
  });

  describe('POST /api/v1/users', () => {
    it('should create a new user', async () => {
      const userData = {
        email: 'newuser@example.com',
        name: 'New User'
      };

      const response = await request(app)
        .post('/api/v1/users')
        .send(userData)
        .expect(201);

      expect(response.body).toHaveProperty('id');
      expect(response.body.email).toBe(userData.email);
      expect(response.body.name).toBe(userData.name);
    });

    it('should return validation error for invalid data', async () => {
      const userData = {
        email: 'invalid-email',
        name: ''
      };

      const response = await request(app)
        .post('/api/v1/users')
        .send(userData)
        .expect(400);

      expect(response.body).toHaveProperty('error');
    });

    it('should return conflict error for duplicate email', async () => {
      const userData = {
        email: 'admin@example.com', // Existing email
        name: 'Another User'
      };

      const response = await request(app)
        .post('/api/v1/users')
        .send(userData)
        .expect(409);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('GET /api/v1/users/:id', () => {
    let userId;

    beforeAll(async () => {
      // Create a user for testing
      const userData = {
        email: 'getuser@example.com',
        name: 'Get User'
      };

      const response = await request(app)
        .post('/api/v1/users')
        .send(userData)
        .expect(201);

      userId = response.body.id;
    });

    it('should return user by ID', async () => {
      const response = await request(app)
        .get(`/api/v1/users/${userId}`)
        .expect(200);

      expect(response.body.id).toBe(userId);
      expect(response.body).toHaveProperty('email');
      expect(response.body).toHaveProperty('name');
    });

    it('should return 404 for non-existent user', async () => {
      const fakeId = '550e8400-e29b-41d4-a716-446655440000';
      
      const response = await request(app)
        .get(`/api/v1/users/${fakeId}`)
        .expect(404);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('PUT /api/v1/users/:id', () => {
    let userId;

    beforeAll(async () => {
      // Create a user for testing
      const userData = {
        email: 'updateuser@example.com',
        name: 'Update User'
      };

      const response = await request(app)
        .post('/api/v1/users')
        .send(userData)
        .expect(201);

      userId = response.body.id;
    });

    it('should update user', async () => {
      const updateData = {
        name: 'Updated Name'
      };

      const response = await request(app)
        .put(`/api/v1/users/${userId}`)
        .send(updateData)
        .expect(200);

      expect(response.body.name).toBe(updateData.name);
      expect(response.body.id).toBe(userId);
    });

    it('should return 404 for non-existent user', async () => {
      const fakeId = '550e8400-e29b-41d4-a716-446655440000';
      const updateData = { name: 'New Name' };
      
      const response = await request(app)
        .put(`/api/v1/users/${fakeId}`)
        .send(updateData)
        .expect(404);

      expect(response.body).toHaveProperty('error');
    });
  });

  describe('DELETE /api/v1/users/:id', () => {
    let userId;

    beforeEach(async () => {
      // Create a user for testing
      const userData = {
        email: `deleteuser${Date.now()}@example.com`,
        name: 'Delete User'
      };

      const response = await request(app)
        .post('/api/v1/users')
        .send(userData)
        .expect(201);

      userId = response.body.id;
    });

    it('should delete user', async () => {
      await request(app)
        .delete(`/api/v1/users/${userId}`)
        .expect(204);

      // Verify user is deleted
      await request(app)
        .get(`/api/v1/users/${userId}`)
        .expect(404);
    });

    it('should return 404 for non-existent user', async () => {
      const fakeId = '550e8400-e29b-41d4-a716-446655440000';
      
      const response = await request(app)
        .delete(`/api/v1/users/${fakeId}`)
        .expect(404);

      expect(response.body).toHaveProperty('error');
    });
  });
});