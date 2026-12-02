export function isImageAvatar(value?: string | null): boolean {
  return Boolean(value && value.startsWith('/assets/avatars/'));
}

export function AvatarFace({ value, fallback, className = '' }: { value?: string | null; fallback?: string; className?: string }) {
  const avatar = value || fallback || '🦊';
  if (isImageAvatar(avatar)) {
    return <img src={avatar} alt="" draggable={false} className={`w-full h-full object-cover rounded-full ${className}`} />;
  }
  return <>{avatar}</>;
}
