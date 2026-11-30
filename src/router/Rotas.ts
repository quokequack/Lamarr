const Rotas = {
  path: '/',
  component: () => import('../components/Layout.vue'),
  children: [
    {
      path: '',
      name: 'home',
      component: () => import('../views/PaginaPrincipal.vue'),
    },
    {
      path: 'login',
      name: 'login',
      component: () => import('../views/Login.vue'),
    },
    {
      path: 'recuperar-senha',
      name: 'recuperar-senha',
      component: () => import('../views/RecuperarSenha.vue'),
    },
    {
      path: 'cadastro',
      name: 'cadastro',
      component: () => import('../views/Cadastro.vue'),
    },
    {
      path: 'trilhas',
      name: 'trilhas',
      meta: { requiresAuth: true },
      component: () => import('../views/Trilhas.vue'),
    },
    {
      path: 'trilhas/nova',
      name: 'nova-trilha',
      component: () => import('../views/NovaTrilha.vue'),
    },
    {
      path: 'trilhas/resultado/:trailId',
      name: 'resultado-trilha',
      component: () => import('../views/ResultadoTrilha.vue'),
    },
    {
      path: ':pathMatch(.*)*',
      name: 'not-found',
      component: () => import('../views/PaginaNaoEcontrada.vue'),
    },
  ],
}

export default Rotas
