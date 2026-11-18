'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from '@/store/auth';

export default function Home() {
  const router = useRouter();
  const { ready, token } = useAuth();
  useEffect(() => {
    if (ready) router.replace(token ? '/dashboard' : '/login');
  }, [ready, token, router]);
  return null;
}
