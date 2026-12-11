export const PROTOCOL_VERSION = 2;
export const MAX_PLAYERS = 8;
export const MAX_CARS = 20;
export const validRoomCode = (value) => typeof value === 'string' && /^\d{4}$/.test(value);
export const validTimeId = (value) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,40}$/.test(value);
