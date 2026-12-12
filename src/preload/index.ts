import { contextBridge, ipcRenderer } from 'electron';
import { CANAL } from '../shared/canais';
import type { ApiIngles } from '../shared/tipos';

/** Assina um canal e devolve a função que cancela a assinatura. */
function assinar<T>(canal: string, cb: (valor: T) => void): () => void {
  const ouvinte = (_e: Electron.IpcRendererEvent, valor: T) => cb(valor);
  ipcRenderer.on(canal, ouvinte);
  return () => ipcRenderer.removeListener(canal, ouvinte);
}

// A superfície mínima que o renderer pode usar. Nenhum segredo passa por aqui.
const api: ApiIngles = {
  estado: {
    obter: () => ipcRenderer.invoke(CANAL.estadoObter),
    aoMudar: (cb) => assinar(CANAL.estadoMudou, cb),
    definirBolinha: (ligada) => ipcRenderer.invoke(CANAL.estadoBolinha, ligada),
    fecharChat: () => ipcRenderer.invoke(CANAL.chatFechar),
    abrirChat: (tela) => ipcRenderer.invoke(CANAL.chatAbrir, tela),
    telaChatPendente: () => ipcRenderer.invoke(CANAL.chatTelaPendente),
    aoPedirTelaChat: (cb) => assinar(CANAL.chatIrPara, () => cb()),
    abrirPreferencias: (secao) => ipcRenderer.invoke(CANAL.prefsAbrir, secao),
    secaoPrefsPendente: () => ipcRenderer.invoke(CANAL.prefsSecaoPendente),
    aoIrParaSecaoPrefs: (cb) => assinar(CANAL.prefsIrPara, cb),
  },
  tutor: {
    perguntar: (texto) => ipcRenderer.invoke(CANAL.tutorPerguntar, texto),
    conversar: (pedido) => ipcRenderer.invoke(CANAL.tutorConversar, pedido),
    corrigir: (texto) => ipcRenderer.invoke(CANAL.tutorCorrigir, texto),
  },
  palavras: {
    listar: () => ipcRenderer.invoke(CANAL.palavrasListar),
    salvar: (p) => ipcRenderer.invoke(CANAL.palavrasSalvar, p),
    remover: (id) => ipcRenderer.invoke(CANAL.palavrasRemover, id),
    revisar: (id, resposta) => ipcRenderer.invoke(CANAL.palavrasRevisar, id, resposta),
    aoMudar: (cb) => assinar(CANAL.palavrasMudou, cb),
  },
  voz: {
    falar: (texto) => ipcRenderer.invoke(CANAL.vozFalar, texto),
    falarNativo: (texto) => ipcRenderer.invoke(CANAL.vozFalarNativo, texto),
    parar: () => ipcRenderer.invoke(CANAL.vozParar),
    registrarMotor: (m) => ipcRenderer.send(CANAL.vozMotor, m),
    aoMudarStatus: (cb) => assinar(CANAL.vozStatus, cb),
  },
  fala: {
    reconhecer: (amostras) => ipcRenderer.invoke(CANAL.falaReconhecer, amostras),
    preparar: () => ipcRenderer.invoke(CANAL.falaPreparar),
    pedirMicrofone: () => ipcRenderer.invoke(CANAL.falaMicrofone),
    aoMudarStatus: (cb) => assinar(CANAL.falaStatus, cb),
  },
  atalho: {
    definir: (acelerador) => ipcRenderer.invoke(CANAL.atalhoDefinir, acelerador),
    pegarPendente: () => ipcRenderer.invoke(CANAL.atalhoPendente),
    aoExplicar: (cb) => assinar(CANAL.atalhoExplicar, cb),
  },
  config: {
    obter: () => ipcRenderer.invoke(CANAL.configObter),
    salvar: (p) => ipcRenderer.invoke(CANAL.configSalvar, p),
    salvarSegredo: (campo, valor) => ipcRenderer.invoke(CANAL.configSegredo, campo, valor),
    removerSegredo: (campo) => ipcRenderer.invoke(CANAL.configRemoverSegredo, campo),
    aoMudar: (cb) => assinar(CANAL.configMudou, cb),
  },
  conta: {
    obter: () => ipcRenderer.invoke(CANAL.contaObter),
    atualizar: () => ipcRenderer.invoke(CANAL.contaAtualizar),
    pedirCodigo: (email) => ipcRenderer.invoke(CANAL.contaPedirCodigo, email),
    entrar: (email, codigo) => ipcRenderer.invoke(CANAL.contaEntrar, email, codigo),
    sair: () => ipcRenderer.invoke(CANAL.contaSair),
    assinar: (plano, ciclo) => ipcRenderer.invoke(CANAL.contaAssinar, plano, ciclo),
    gerenciar: () => ipcRenderer.invoke(CANAL.contaGerenciar),
    cancelar: () => ipcRenderer.invoke(CANAL.contaCancelar),
    excluir: () => ipcRenderer.invoke(CANAL.contaExcluir),
    aoMudar: (cb) => assinar(CANAL.contaMudou, cb),
  },
  atualizacao: {
    obter: () => ipcRenderer.invoke(CANAL.atualizacaoObter),
    executar: () => ipcRenderer.invoke(CANAL.atualizacaoExecutar),
    aoMudar: (cb) => assinar(CANAL.atualizacaoMudou, cb),
  },
  copiar: (texto) => ipcRenderer.invoke(CANAL.copiar, texto),
  orbe: {
    clicar: () => ipcRenderer.send(CANAL.orbeClicar),
    arrastar: (dx, dy) => ipcRenderer.send(CANAL.orbeArrastar, dx, dy),
    soltar: () => ipcRenderer.send(CANAL.orbeSoltar),
  },
};

contextBridge.exposeInMainWorld('ingles', api);
