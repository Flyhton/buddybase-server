import { EventEmitter } from 'node:events';
import type { FriendshipStatus, MessageView } from '@kidsplace/shared';

export const events = new EventEmitter();

export function emitMessage(roomId: string, message: MessageView): void {
  events.emit('message:new', { roomId, message });
}

export function emitPresence(accountId: string, online: boolean): void {
  events.emit('presence:update', { accountId, online });
}

export function emitFriendship(friendshipId: string, status: FriendshipStatus): void {
  events.emit('friendship:update', { friendshipId, status });
}

export function emitVoiceWaiting(roomId: string, count: number): void {
  events.emit('voice:waiting', { roomId, count });
}
