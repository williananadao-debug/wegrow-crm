-- Fotos da instalação no cadastro do veículo (instalador): lista de { path, nome, em }.
-- Os arquivos ficam no bucket privado "contratos", em <empresa_id>/rastreio-veiculos/<veiculo_id>/.
alter table public.rastreio_veiculos add column if not exists fotos jsonb not null default '[]'::jsonb;
