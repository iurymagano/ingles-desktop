// Nomes dos canais IPC. Um único lugar, usado pelo main e pelo preload.
export const CANAL = {
  estadoObter: 'estado:obter',
  estadoMudou: 'estado:mudou',
  estadoBolinha: 'estado:bolinha',
  chatFechar: 'chat:fechar',
  chatAbrir: 'chat:abrir',
  chatTelaPendente: 'chat:tela-pendente',
  chatIrPara: 'chat:ir-para',
  prefsAbrir: 'prefs:abrir',
  prefsSecaoPendente: 'prefs:secao-pendente',
  prefsIrPara: 'prefs:ir-para',

  tutorPerguntar: 'tutor:perguntar',
  tutorConversar: 'tutor:conversar',
  tutorCorrigir: 'tutor:corrigir',

  palavrasListar: 'palavras:listar',
  palavrasSalvar: 'palavras:salvar',
  palavrasRemover: 'palavras:remover',
  palavrasRevisar: 'palavras:revisar',
  palavrasMudou: 'palavras:mudou',

  vozFalar: 'voz:falar',
  vozFalarNativo: 'voz:falar-nativo',
  vozParar: 'voz:parar',
  vozMotor: 'voz:motor',
  vozStatus: 'voz:status',

  falaReconhecer: 'fala:reconhecer',
  falaPreparar: 'fala:preparar',
  falaMicrofone: 'fala:microfone',
  falaStatus: 'fala:status',

  atalhoDefinir: 'atalho:definir',
  atalhoPendente: 'atalho:pendente',
  atalhoExplicar: 'atalho:explicar',

  configObter: 'config:obter',
  configSalvar: 'config:salvar',
  configSegredo: 'config:segredo',
  configRemoverSegredo: 'config:remover-segredo',
  configMudou: 'config:mudou',

  contaObter: 'conta:obter',
  contaAtualizar: 'conta:atualizar',
  contaPedirCodigo: 'conta:pedir-codigo',
  contaEntrar: 'conta:entrar',
  contaSair: 'conta:sair',
  contaAssinar: 'conta:assinar',
  contaGerenciar: 'conta:gerenciar',
  contaCancelar: 'conta:cancelar',
  contaExcluir: 'conta:excluir',
  contaMudou: 'conta:mudou',
  atualizacaoObter: 'atualizacao:obter',
  atualizacaoExecutar: 'atualizacao:executar',
  atualizacaoMudou: 'atualizacao:mudou',

  copiar: 'copiar:texto',

  orbeClicar: 'orbe:clicar',
  orbeArrastar: 'orbe:arrastar',
  orbeSoltar: 'orbe:soltar',
} as const;
