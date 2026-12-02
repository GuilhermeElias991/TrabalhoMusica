# 🎸 Identificador Inteligente de Acordes

Trabalho Final — Fundamentos de Inteligência Artificial.

O usuário toca um acorde (violão/guitarra) e o sistema diz **qual acorde foi tocado**.
O áudio pode vir de **upload de arquivo** ou direto do **microfone**.

## Como funciona

O enunciado exige um **modelo de visão computacional treinado no Teachable Machine**.
Para usar imagens com um problema de áudio, o sistema converte o som em uma **imagem**:

```
 áudio do acorde ──► detecta o ataque ──► espectrograma 224×224 ──► modelo de imagem (Teachable Machine) ──► acorde
 (upload/microfone)                      (tempo × frequência musical)
```

- **Espectrograma**: eixo horizontal = 2 s de tempo a partir do ataque; eixo vertical = frequência em escala
  musical (C2 a C7). Cada acorde deixa um "desenho" próprio de linhas horizontais (as notas e seus harmônicos).
  É essa imagem que o modelo classifica.
- **Análise harmônica (referência)**: em paralelo, o sistema calcula o **cromagrama** (quanto de cada nota
  C, C#, D… aparece no som) e compara com os moldes de 96 acordes (maiores, menores, 7, m7, maj7, sus2, sus4, dim).
  Ela funciona mesmo sem modelo e serve de **comparação** com a IA no relatório.

## Como rodar

Precisa só do [Node.js](https://nodejs.org) (sem `npm install`). O microfone exige `localhost` ou https,
por isso o sistema roda em um servidorzinho local:

```powershell
node server.js
```

Abra <http://localhost:5173>. O modelo e o ZIP do dataset usam bibliotecas baixadas da internet (CDN).

| Página | Para quê |
|---|---|
| `index.html` — **Identificar acorde** | Upload ou microfone (gravar 3 s ou modo contínuo), resultado, notas, espectrograma e **registro de testes com acurácia** |
| `dataset.html` — **Gerar dataset** | Converte gravações em imagens por classe e baixa um ZIP com `treino/` e `teste/` separados |

## Passo a passo do trabalho

**Etapa 1 — Definição.** Escolham as classes, por exemplo: `C`, `G`, `D`, `Am`, `Em` (mínimo 3).

**Etapa 2 — Dataset.** Juntem gravações reais de cada acorde. Dá para gravar pela própria página
*Gerar dataset* (opção C, microfone) ou usar um dataset público. No Kaggle há bases de acordes de violão em WAV;
procurem por "guitar chords" e citem a fonte no relatório. Variem o instrumento, a força da batida, o dedilhado,
o ambiente e o microfone.

- Opção A: uma pasta com subpastas por acorde (`acordes/C/*.wav`, `acordes/Am/*.wav`…).
- "Imagens por áudio" cria variações (pequeno deslocamento no tempo e ruído). Exemplo: 20 gravações × 3 = 60 imagens.
- "Reservar para teste" separa **gravações inteiras** para teste, para que a mesma gravação nunca esteja no treino e no teste.
  Para ter ≥ 15 testes por classe com 25% reservado, são precisos cerca de 60 áudios por classe.
  Outra opção é reservar 0% aqui e gravar os testes depois.

**Etapa 3 — Treinamento.** No [Teachable Machine](https://teachablemachine.withgoogle.com/) → *Projeto de imagem*
→ *Modelo de imagem padrão*. Criem uma classe por acorde e façam **Upload** das imagens de `treino/<classe>/`.
Cliquem em *Treinar modelo*.

**Exportar o modelo.** Em *Exportar modelo* → *Tensorflow.js*:
- **Fazer upload (link)**: copiem o link e colem no campo *Modelo Teachable Machine* da página principal; ou
- **Download**: descompactem `model.json`, `metadata.json` e `weights.bin` na pasta `model/` deste projeto.
  O modelo passa a carregar sozinho.

**Etapa 4 — Testes.** Na página principal, analisem cada áudio de teste (upload ou microfone), digitem o acorde
que foi realmente tocado e cliquem em **Registrar teste**. A página monta a tabela de acertos/erros, a
**acurácia geral e por classe** (Teachable Machine × análise harmônica) e exporta um **CSV** para o relatório.
O botão *Baixar imagem* salva o espectrograma para usar como evidência visual.

**Etapa 5 — Análise.** Situações que costumam causar erro e valem ser testadas:
- acordes com notas em comum (C × Am, G × Em, G × G7);
- gravações com ruído de fundo, voz ou outro instrumento;
- violão desafinado ou instrumento diferente do usado no treino;
- acorde abafado/curto ou só parte das cordas soando;
- inversões e posições diferentes no braço (pestana × aberto).

> ⚠️ Não alterem os parâmetros do espectrograma (`SPECTRO_DEFAULTS` em `js/features.js`) nem o mapa de
> cores (`js/audio-io.js`) depois de gerar o dataset. O modelo só funciona com imagens feitas do mesmo jeito.

## Estrutura

```
index.html, dataset.html   páginas
css/style.css              visual
js/features.js             FFT, ataque, cromagrama, espectrograma (imagem do modelo)
js/chords.js               análise harmônica (moldes de acordes) e normalização de nomes (Bb = A#, "lá menor" = Am)
js/audio-io.js             upload, microfone, WAV, desenho da imagem
js/tm-model.js             carregamento e previsão do modelo do Teachable Machine
js/app.js, js/dataset.js   lógica das páginas
server.js                  servidor local
model/                     modelo atual (2º treino, gravações reais): C, D, Em, F, G, A
model-v1-sintetico/        modelo do 1º treino (dataset sintético): C, G, D, Am, Em
AudiosTeste/               gravações reais do grupo (.m4a) e versões em WAV (wav/)
tests/gerar-dataset-real.js  dataset do 2º treino (variações das gravações + sintéticos) → node tests/gerar-dataset-real.js
tests/test-dsp.js          teste automático com acordes sintéticos   →  node tests/test-dsp.js
tests/make-samples.js      gera WAVs sintéticos em samples/ para demo →  node tests/make-samples.js
```

Os arquivos de `samples/` são **sintéticos** (gerados por fórmula) e servem só para testar o sistema.
Não usem esses arquivos como dataset do trabalho.

## Relatório técnico (PDF)

O relatório está em `relatorio/Relatorio_Tecnico_Identificador_de_Acordes.pdf` e é gerado a partir de `relatorio/relatorio.html`.
Os trechos **destacados em amarelo** (integrantes, quantidades, hiperparâmetros, resultados e matriz de confusão) precisam ser
preenchidos com os dados reais do grupo. Para atualizar as capturas (`?demo=G` carrega um exemplo automaticamente) e regerar o PDF,
com o servidor rodando (`node server.js`):

```powershell
node relatorio/gerar-figuras.js
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --no-pdf-header-footer --virtual-time-budget=6000 --print-to-pdf="relatorio\Relatorio_Tecnico_Identificador_de_Acordes.pdf" "http://localhost:5173/relatorio/relatorio.html"
```
