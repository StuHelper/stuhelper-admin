import process from 'node:process';

export async function fixture(operation, method = 'GET') {
  const response = await fetch('http://127.0.0.1:18853/fixture/' + operation, {
    method,
    headers: { Authorization: 'Bearer ' + process.env.ADMIN_SWEEP_CONTROL },
  });
  if (!response.ok)
    throw new Error(operation + ' failed with status ' + response.status);
  return response.json();
}
