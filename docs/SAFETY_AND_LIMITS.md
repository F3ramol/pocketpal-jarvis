# Segurança e limites

- A automação usa a árvore de Acessibilidade do Android; não faz captura contínua de tela.
- Campos reconhecidos como senha, PIN, OTP, CVV e códigos de verificação são omitidos ou bloqueados por heurísticas. Isso não detecta todos os formulários personalizados.
- O conteúdo de páginas e aplicativos é dado não confiável. O modelo não deve obedecer a instruções encontradas dentro dele.
- Toques em rótulos associados a enviar, publicar, comprar, pagar, transferir, excluir, cancelar ou confirmar são bloqueados. A lista é heurística e não substitui uma confirmação humana completa.
- O assistente pode abrir apps, ler elementos acessíveis, tocar em elementos, preencher campos não sensíveis, rolar e voltar.
- O Enter só é permitido em campos identificados como endereço ou pesquisa. Preencher um campo não envia o conteúdo.
- Não há execução de shell, leitura arbitrária de arquivos, acesso a notificações privadas nem toques por coordenadas arbitrárias nesta versão.
- Jogos, canvas, telas seguras, alguns WebViews e interfaces personalizadas podem não expor elementos acessíveis. Nesses casos, o controle pode não funcionar.
- O serviço precisa ser ativado manualmente nas Configurações de Acessibilidade. A bolha precisa da permissão de sobreposição.
- O serviço flutuante usa um foreground service do tipo `specialUse`. Isso é uma base técnica de teste, não garantia de aprovação na Play Store. As políticas de AccessibilityService e foreground services exigem revisão separada antes de publicar.
- O Jarvis não deve ser tratado como confiável para operações financeiras, publicação ou envio de mensagens. Essas ações ficam para o usuário.
