import Conversation from './Conversation';

export default async function CrmConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <Conversation contactId={Number(id)} />;
}
