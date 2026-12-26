import { readFileSync } from 'node:fs';

const PASTA_DE_DADOS = new URL('../../dados/', import.meta.url);

function lerTexto(nome) {
  return readFileSync(new URL(nome, PASTA_DE_DADOS), 'utf8').replace(/\r\n/g, '\n');
}

function lerLista(nome) {
  const lista = JSON.parse(lerTexto(nome));
  if (!Array.isArray(lista)) {
    throw new Error(`dados/${nome} deve conter uma lista`);
  }
  return lista;
}

function lerVersaoDaPolitica(texto) {
  const primeiraLinha = texto.split('\n', 1)[0];
  const encontrada = /^versao:\s*(\S+)\s*$/.exec(primeiraLinha);
  if (!encontrada) {
    throw new Error('a primeira linha de dados/politica-de-uso.md deve declarar "versao: <valor>"');
  }
  return encontrada[1];
}

export const SALAS = lerLista('salas.json').map(({ id, nome, capacidade, recursos }) => ({ id, nome, capacidade, recursos }));
export const RESERVAS_INICIAIS = lerLista('reservas.json');
export const POLITICA_DE_USO = lerTexto('politica-de-uso.md');
export const VERSAO_DA_POLITICA = lerVersaoDaPolitica(POLITICA_DE_USO);
