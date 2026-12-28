import { useGetChatStatus } from '@/api/generated/endpoints/ai/ai';

const WAKING_CHECK_MS = 3000;

/** The first check also wakes a sleeping assistant, then this asks again until it is ready. */
export function useChatStatus() {
  const { data, isError } = useGetChatStatus({
    query: {
      staleTime: 60_000,
      refetchInterval: ({ state }) => (state.data?.data.ready === false ? WAKING_CHECK_MS : false),
    },
  });
  const ready = data?.data.ready ?? false;
  return { ready, waking: !ready && !isError };
}
