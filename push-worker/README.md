# Serviço de avisos da Barbearia do Ygodo

Este Worker envia Web Push ao aparelho do barbeiro, sem Cloud Functions e sem trocar o Firebase do plano Spark. O envio usa Web Push e guarda somente a inscrição do aparelho e os identificadores de avisos já enviados no KV.

## Publicar no Cloudflare

1. Crie ou entre em uma conta Cloudflare e abra Workers & Pages, depois KV.
2. Crie um namespace chamado barbearia-alertas.
3. Copie o ID mostrado pelo Cloudflare e substitua COLE_AQUI_O_ID_DO_NAMESPACE_KV em wrangler.toml.
4. Instale o Node.js, se ainda não estiver instalado. Nesta pasta, execute npm install, npx wrangler@latest login e npx wrangler@latest deploy.
5. O Cloudflare mostrará um endereço terminado em .workers.dev. Esse endereço será usado em PUSH_API_URL no arquivo firebase-config.js.

O primeiro acesso a /api/vapid-public-key gera as chaves VAPID e guarda a chave privada dentro do KV. Ela não fica no GitHub nem no código público.

## Conectar o site e o Firebase

1. Preencha PUSH_API_URL com o endereço .workers.dev e publique a alteração do site no GitHub.
2. Publique também as regras de database.rules.json no Realtime Database. A nova regra permite validar a prova mínima do pedido sem publicar nome ou telefone.
3. No iPhone, abra https://barbeariadoygodo.com.br/admin.html no Safari, toque em Compartilhar, Adicionar à Tela de Início e depois abra o painel pelo novo ícone.
4. Entre no painel, toque em Ativar notificações e permita os avisos. Um aviso de teste confirma o cadastro.

O painel precisa estar instalado na Tela de Início para Web Push no iPhone com iOS 16.4 ou posterior. O iPhone não precisa manter o painel aberto para receber os avisos.
