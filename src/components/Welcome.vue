<template>
  <section id="top" class="welcome" aria-labelledby="welcome-title">
    <v-container class="welcome__content">
      <div class="welcome__copy">
        <p class="welcome__eyebrow">Aprender, com direção</p>
        <h1 id="welcome-title">Bem-vindos ao Lamarr</h1>
        <p class="welcome__summary">
          Um ponto de partida para transformar o que você quer aprender em próximos passos claros.
        </p>
        <v-btn class="welcome__action" color="surface" size="large" to="/trilhas/nova">
          Começar uma trilha
          <v-icon end icon="mdi-arrow-up-right" />
        </v-btn>
      </div>

      <figure class="welcome__trail" aria-labelledby="example-trail-title">
        <figcaption class="welcome__trail-caption">Exemplo de trilha</figcaption>
        <h2 id="example-trail-title">Seu primeiro site, passo a passo.</h2>

        <ol class="welcome__modules" aria-label="Módulos da trilha de exemplo">
          <li class="welcome__module">
            <span class="welcome__module-number" aria-hidden="true">01</span>
            <div>
              <h3>Estrutura com HTML</h3>
              <p>Crie títulos, textos e links.</p>
            </div>
          </li>
          <li class="welcome__module">
            <span class="welcome__module-number" aria-hidden="true">02</span>
            <div>
              <h3>Estilo com CSS</h3>
              <p>Trabalhe cores e espaçamento.</p>
            </div>
          </li>
          <li class="welcome__module">
            <span class="welcome__module-number" aria-hidden="true">03</span>
            <div>
              <h3>Seu primeiro site</h3>
              <p>Monte e publique uma página.</p>
            </div>
          </li>
        </ol>

        <p class="welcome__trail-note">A sua trilha será criada a partir das suas respostas.</p>
      </figure>
    </v-container>
  </section>
</template>

<style scoped>
.welcome {
  align-items: center;
  background: rgb(var(--v-theme-primary));
  color: rgb(var(--v-theme-surface));
  display: flex;
  min-height: min(640px, 72vh);
}

.welcome__content {
  align-items: center;
  display: grid;
  gap: clamp(2rem, 5vw, 5rem);
  grid-template-columns: minmax(0, 1fr) minmax(0, 0.85fr);
  padding-block: 5rem;
}

.welcome__copy {
  max-width: 700px;
}

.welcome__eyebrow {
  color: rgb(var(--v-theme-secondary));
  font-size: 0.8rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  margin: 0 0 1.5rem;
  text-transform: uppercase;
}

h1 {
  font-size: clamp(3.25rem, 8vw, 7.5rem);
  letter-spacing: -0.08em;
  line-height: 0.92;
  margin: 0;
  max-width: 7ch;
}

.welcome__summary {
  color: rgb(var(--v-theme-accent));
  font-size: clamp(1rem, 1.8vw, 1.25rem);
  line-height: 1.5;
  margin: 2rem 0;
  max-width: 32rem;
}

.welcome__action {
  color: rgb(var(--v-theme-primary)) !important;
  font-weight: 700;
  letter-spacing: 0.02em;
}

.welcome__trail {
  --trail-accent: #e4002b;
  background: #fff;
  color: #000;
  font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif;
  margin: 0;
  max-width: 30rem;
  padding: clamp(1.5rem, 3vw, 2.5rem);
  width: 100%;
}

.welcome__trail-caption {
  border-bottom: 1px solid #d9d9d9;
  color: #555;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.08em;
  padding-bottom: 1rem;
  text-transform: uppercase;
}

.welcome__trail h2 {
  font-size: clamp(1.8rem, 3vw, 2.75rem);
  font-weight: 700;
  letter-spacing: -0.055em;
  line-height: 1.05;
  margin: 1.25rem 0 2rem;
  max-width: 12ch;
}

.welcome__modules {
  list-style: none;
  margin: 0;
  padding: 0;
}

.welcome__module {
  display: grid;
  gap: 1rem;
  grid-template-columns: 2.5rem minmax(0, 1fr);
  padding-bottom: 1.75rem;
  position: relative;
}

.welcome__module:not(:last-child)::before {
  background: var(--trail-accent);
  bottom: 0;
  content: '';
  left: calc(1.25rem - 0.5px);
  position: absolute;
  top: 2.5rem;
  width: 1px;
}

.welcome__module:last-child {
  padding-bottom: 0;
}

.welcome__module-number {
  align-items: center;
  border: 1px solid var(--trail-accent);
  border-radius: 50%;
  color: var(--trail-accent);
  display: flex;
  font-size: 0.85rem;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  height: 2.5rem;
  justify-content: center;
  width: 2.5rem;
}

.welcome__module h3 {
  font-size: 1rem;
  font-weight: 700;
  letter-spacing: -0.02em;
  line-height: 1.3;
  margin: 0.1rem 0 0.35rem;
}

.welcome__module p {
  color: #555;
  font-size: 0.875rem;
  line-height: 1.5;
  margin: 0;
}

.welcome__trail-note {
  border-top: 1px solid #d9d9d9;
  color: #555;
  font-size: 0.8125rem;
  line-height: 1.5;
  margin: 1.75rem 0 0;
  padding-top: 1rem;
}

@media (max-width: 900px) {
  .welcome__content {
    grid-template-columns: minmax(0, 1fr);
    padding-block: 4rem;
  }

  .welcome__trail {
    justify-self: start;
  }
}

@media (max-width: 700px) {
  h1 {
    font-size: clamp(3rem, 16vw, 5rem);
  }
}
</style>
