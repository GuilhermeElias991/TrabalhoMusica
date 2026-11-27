# Treinamento de demonstração no Teachable Machine (dataset SINTÉTICO)

Feito em 27/11/2026 para validar o fluxo completo. **Não substitui o treino com gravações reais exigido no trabalho.**

- Dataset: `node tests/gerar-dataset-sintetico.js` → 5 classes (C, G, D, Am, Em), 60 imagens de treino e 15 de teste por classe.
  Os acordes são sintetizados com variações de formação, afinação, batida, timbre, ruído e posição do ataque. O teste usa sementes diferentes das do treino.
- Teachable Machine: Projeto de imagem → Modelo de imagem padrão; épocas 50, lote 16, taxa de aprendizado 0,001 (padrão).
- Teste: 75 imagens inéditas enviadas uma a uma na prévia do Teachable Machine (`teste-teachable-machine-sintetico.csv`).

**Acurácia: 65/75 = 86,7%**

| Esperado ↓ / Previsto → | C | G | D | Am | Em | Acurácia |
|---|---|---|---|---|---|---|
| C  | **15** | 0 | 0 | 0 | 0 | 100% |
| G  | 0 | **11** | 0 | 0 | 4 | 73% |
| D  | 1 | 0 | **14** | 0 | 0 | 93% |
| Am | 0 | 0 | 0 | **14** | 1 | 93% |
| Em | 1 | 0 | 3 | 0 | **11** | 73% |

Observações:
- O erro mais frequente foi **G → Em** (4 casos). Os dois acordes têm as notas G e B em comum.
- Em também foi confundido com D (3 casos) e com C (1 caso). Em quase todos os erros a probabilidade da classe vencedora ficou baixa (48–69%), exceto em Am → Em (90%) e Em → D (86%).
- Para comparação, a análise harmônica (sem IA) acertou 70/75 (93,3%) nos mesmos áudios de teste.

## Modelo exportado e usado pelo sistema

O modelo foi exportado (Tensorflow.js → Download) para `model/` e o sistema passou a carregá-lo sozinho (selo "ativo · 5 acordes").
Os mesmos 75 áudios de teste (`dataset-sintetico/teste-audio/`) passaram pelo pipeline do próprio sistema (decodificação no navegador → espectrograma → modelo):

| Método | Acertos | Acurácia |
|---|---|---|
| IA (Teachable Machine) dentro do sistema | 67/75 | 89,3% |
| Análise harmônica (sem IA) | 71/75 | 94,7% |

Por classe (IA): C 15/15 · G 12/15 · D 15/15 · Am 14/15 · Em 11/15. Erros: G→Em (3), Em→D (3), Em→C (1), Am→Em (1).
A pequena diferença em relação à prévia do Teachable Machine (65/75) vem da reamostragem do áudio feita pelo navegador.

**Limitação observada:** o exemplo `samples/G.wav`, criado por um gerador mais simples (timbre diferente do usado no treino), foi classificado como **Em**.
É um caso concreto de queda de desempenho com dados diferentes dos de treino (pergunta 4 da Etapa 5).
