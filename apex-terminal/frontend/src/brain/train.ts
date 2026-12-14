/** Trade Brain — treino: entradas no replay, exercício da semana e quiz de leitura. */
import type { HistoryTrade } from '../lib/types';
import type { Review } from './data';
import { errorCosts } from './stats';

export interface TrainTrade { at: number; symbol: string; day: string; side: 'BUY' | 'SELL'; r: number; reason: string; rule: boolean; exercise?: string }
export interface QuizAnswer { position: number; answer: string; right: boolean; at: number }

const get = <T>(k: string, d: T): T => { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T) ?? d; } catch { return d; } };
const set = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem armazenamento */ } };
export const loadTrain = (login: string) => get<TrainTrade[]>(`apex:brain:train:v1:${login}`, []);
export const saveTrain = (login: string, v: TrainTrade[]) => set(`apex:brain:train:v1:${login}`, v.slice(-500));
export const loadQuiz = (login: string) => get<QuizAnswer[]>(`apex:brain:quiz:v1:${login}`, []);
export const saveQuiz = (login: string, v: QuizAnswer[]) => set(`apex:brain:quiz:v1:${login}`, v.slice(-500));

export interface Exercise { id: string; from: string; steps: string[]; goal: number }
const EX: Record<string, Omit<Exercise, 'id' | 'from'>> = {
  'Entrou antes da confirmação': { steps: ['Faça 10 entradas só depois do fechamento do candle de confirmação', 'Escreva o motivo antes de clicar'], goal: 10 },
  'Entrou atrasado (correu atrás)': { steps: ['10 entradas só no reteste da zona (nunca no candle que já andou)', 'Perdeu o reteste? Deixe passar e anote'], goal: 10 },
  'Moveu para BE cedo': { steps: ['10 trades sem mexer no stop antes de +1R', 'Marque “segui a regra” só se não mexeu'], goal: 10 },
  'Saiu antes do alvo': { steps: ['10 trades deixando o alvo trabalhar até o fim', 'Saída antes só com o sinal do plano'], goal: 10 },
  'Segurou demais (devolveu)': { steps: ['10 trades protegendo no 0,5R depois de +1,5R'], goal: 10 },
  'Sem setup (impulso)': { steps: ['10 entradas só com setup do playbook', 'Escreva o nome do setup no motivo'], goal: 10 },
  'Contra o H4': { steps: ['10 entradas só a favor do H4 (preço do lado certo da MM20)'], goal: 10 },
  'Vingança (logo após loss)': { steps: ['Depois de cada stop no treino, espere 15 velas antes de entrar de novo', '10 trades seguindo a pausa'], goal: 10 },
  'Excesso de trades': { steps: ['Escolha só 1 entrada por sessão de replay, a melhor', 'Faça 10 sessões assim'], goal: 10 },
  'Stop curto demais': { steps: ['10 entradas com o stop atrás da estrutura (não por valor)'], goal: 10 },
};

/** O exercício sai do erro que mais custou nas suas revisões recentes. */
export function weeklyExercise(trades: HistoryTrade[], reviews: Record<string, Review>): Exercise {
  const cost = errorCosts(trades, reviews).find((c) => EX[c.error]);
  if (cost) return { id: cost.error, from: cost.error, ...EX[cost.error] };
  return { id: 'base', from: '', steps: ['10 entradas só com setup do playbook e stop atrás da estrutura', 'Escreva o motivo antes de clicar'], goal: 10 };
}

export const weekStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); };
