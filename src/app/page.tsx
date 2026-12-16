export default function Home() {
  return (
    <main className="home">
      <h1>Ambiente de mensageria Timothy</h1>
      <p>
        Simulação do WhatsApp enviando mensagens para um CRM. Abra o simulador em uma aba
        (como se fosse o celular do cliente) e o CRM em outra (a tela do atendente).
      </p>
      <div className="home-cards">
        <a className="home-card" href="/simulador">
          <h2>Simulador de WhatsApp</h2>
          <p>O cliente informa nome e telefone e envia mensagens, como no WhatsApp.</p>
        </a>
        <a className="home-card" href="/crm">
          <h2>CRM do atendente</h2>
          <p>Lista os contatos que enviaram mensagem e abre o histórico da conversa.</p>
        </a>
      </div>
    </main>
  );
}
