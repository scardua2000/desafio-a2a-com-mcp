export class ErroMcp extends Error {
  constructor(mensagem, { codigo, httpStatus, dados } = {}) {
    super(mensagem);
    this.name = 'ErroMcp';
    this.codigo = codigo;
    this.httpStatus = httpStatus;
    this.dados = dados;
  }
}

export class ErroDeTransporte extends Error {
  constructor(mensagem, opcoes) {
    super(mensagem, opcoes);
    this.name = 'ErroDeTransporte';
  }
}

export class RespostaMcpInesperada extends Error {
  constructor(mensagem) {
    super(mensagem);
    this.name = 'RespostaMcpInesperada';
  }
}

export class EscolhaForaDasAlternativas extends Error {
  constructor(escolha, alternativas) {
    super(`escolha fora das alternativas oferecidas: ${JSON.stringify(escolha)}`);
    this.name = 'EscolhaForaDasAlternativas';
    this.escolha = escolha;
    this.alternativas = alternativas;
  }
}
