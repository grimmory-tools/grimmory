import {describe, expect, it} from 'vitest';

import {API_CONFIG} from './api-config';

describe('API_CONFIG', () => {
  it('uses the page origin for API requests', () => {
    expect(API_CONFIG.BASE_URL).toBe(window.location.origin);
  });

  it('connects to the WebSocket on the page host and port', () => {
    expect(API_CONFIG.BROKER_URL).toBe(`ws://${window.location.host}/ws`);
  });
});
