import { useQuery } from '@tanstack/react-query';
import { api } from './api';

export interface Account {
  companyName: string; loginCode: string | null; access: 'COMPLIMENTARY' | 'TRIAL' | 'PAID'; state: 'OK' | 'EXPIRED' | 'SUSPENDED';
  accessEndsAt: string | null; daysLeft: number | null; planName: string | null; pricePerUser: number | null; seats: number | null; activeEmployees: number;
}

/** The company's own trial or plan. The server answers this even after it has run out. */
export const useAccount = () => useQuery({ queryKey: ['account'], queryFn: () => api.get<Account>('/admin/account'), staleTime: 30000, refetchInterval: 60000 });
