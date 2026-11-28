-- Prueba de permisos de las fotos de productos. Termina con un error intencional para deshacer todo.
do $$
declare ca uuid := gen_random_uuid(); cb uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); pa uuid; pb uuid; r text := '';
begin
  insert into public.companies(id,name,prefix) values (ca,'Comercio A','CA'),(cb,'Comercio B','CB');
  insert into auth.users(id,email) values (ua,'f1@t.l'),(ue,'f2@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,ca,'admin','Admin A','t.f.a'),(ue,ca,'empleado','Vend A','t.f.e');
  insert into public.products(company_id,code,name,prices) values (ca,'1','Torta','{"detal":500}') returning id into pa;
  insert into public.products(company_id,code,name,prices) values (cb,'1','Otro','{"detal":500}') returning id into pb;
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin insert into storage.objects(bucket_id,name) values ('productos', ca||'/'||pa||'-1.webp'); r := r||' | VENDEDOR SUBIÓ FOTO'; exception when others then r := r||' | vendedor no sube fotos: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  insert into storage.objects(bucket_id,name) values ('productos', ca||'/'||pa||'-2.webp'); r := r||' | admin sube foto en su carpeta: OK';
  begin insert into storage.objects(bucket_id,name) values ('productos', cb||'/'||pb||'-3.webp'); r := r||' | ADMIN SUBIÓ EN B'; exception when others then r := r||' | no sube en otro comercio: OK'; end;
  perform public.set_product_image(pa, ca||'/'||pa||'-2.webp'); r := r||' | asigna la foto: '||(select image_path is not null from public.products where id=pa);
  begin perform public.set_product_image(pb, null); r := r||' | CAMBIÓ FOTO DE B'; exception when others then r := r||' | no toca productos de B: OK'; end;
  begin perform public.set_product_image(pa, ca||'/'||pa||'-999.webp'); r := r||' | ACEPTÓ ARCHIVO INEXISTENTE'; exception when others then r := r||' | archivo inexistente rechazado: OK'; end;
  begin perform public.set_product_image(pa, ca||'/'||pb||'-2.webp'); r := r||' | ACEPTÓ RUTA DE OTRO PRODUCTO'; exception when others then r := r||' | ruta de otro producto rechazada: OK'; end;
  execute 'reset role';
  update public.profiles set menus = '["inicio"]' where id = ua;
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.set_product_image(pa, null); r := r||' | CAMBIÓ SIN INVENTARIO'; exception when others then r := r||' | sin Inventario no cambia fotos: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  r := r||' | vendedor ve la foto en el producto: '||(select image_path is not null from public.products where id=pa);
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
