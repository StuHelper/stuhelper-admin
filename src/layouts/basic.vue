<script setup lang="ts">
import SessionControls from '#/components/SessionControls.vue';
import AdminShell from '#/shell/AdminShell.vue';

defineOptions({ name: 'BasicLayoutWrapper' });
</script>

<template>
  <AdminShell>
    <template #user-dropdown>
      <SessionControls />
    </template>
  </AdminShell>
</template>
