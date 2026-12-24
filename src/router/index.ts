import { createRouter, createWebHistory } from 'vue-router'
import AgentsView from '@/views/AgentsView.vue'
import OntologiesView from '@/views/OntologiesView.vue'
import OpenMetadataView from '@/views/OpenMetadataView.vue'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      redirect: '/ontologies',
    },
    {
      path: '/ontologies',
      name: 'ontologies-home',
      component: OntologiesView,
    },
    {
      path: '/ontologies/:workspaceId',
      name: 'domain',
      component: OntologiesView,
    },
    {
      path: '/domains/:domainId',
      redirect: (to) => `/ontologies/${String(to.params.domainId || '')}`,
    },
    {
      path: '/experts/:expertId',
      redirect: (to) => `/ontologies/${String(to.params.expertId || '')}`,
    },
    {
      path: '/agents',
      name: 'task',
      component: AgentsView,
    },
    {
      path: '/tasks/:taskId?',
      redirect: '/agents',
    },
    {
      path: '/openmetadata',
      name: 'connectors',
      component: OpenMetadataView,
    },
    {
      path: '/connectors',
      redirect: '/openmetadata',
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/ontologies',
    },
  ],
  scrollBehavior: () => ({ top: 0 }),
})

router.afterEach((to) => {
  document.title =
    to.name === 'task'
      ? 'Ask Data · Conversational Data Analytics'
      : 'Steward Console · Ontology Modeling Studio'
})

export default router
