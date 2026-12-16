import Inbox from '../Inbox';
import Conversation from './Conversation';

export default async function CrmConversationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const contactId = Number(id);
  return <Inbox activeId={contactId}><Conversation contactId={contactId} /></Inbox>;
}
