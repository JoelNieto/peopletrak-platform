import { TestBed } from '@angular/core/testing';
import { TokenStore } from './token.store';

describe('TokenStore', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });
  afterEach(() => vi.restoreAllMocks());

  it('starts empty when nothing is stored', () => {
    expect(TestBed.inject(TokenStore).token()).toBeNull();
  });

  it('restores the token from sessionStorage', () => {
    sessionStorage.setItem('pt.session', 'abc');
    expect(TestBed.inject(TokenStore).token()).toBe('abc');
  });

  it('persists the token in sessionStorage only, never localStorage', () => {
    const store = TestBed.inject(TokenStore);
    store.set('tok-1');
    expect(store.token()).toBe('tok-1');
    expect(sessionStorage.getItem('pt.session')).toBe('tok-1');
    expect(localStorage.getItem('pt.session')).toBeNull();
  });

  it('removes the stored token when set to null', () => {
    const store = TestBed.inject(TokenStore);
    store.set('tok-1');
    store.set(null);
    expect(store.token()).toBeNull();
    expect(sessionStorage.getItem('pt.session')).toBeNull();
  });

  it('keeps the token in memory when storage is unavailable', () => {
    const store = TestBed.inject(TokenStore);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => store.set('mem')).not.toThrow();
    expect(store.token()).toBe('mem');
  });

  it('starts empty when reading storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(TestBed.inject(TokenStore).token()).toBeNull();
  });
});
