-- Prueba del menú por usuario. Termina con un error intencional para deshacer todo.
do $$
declare ca uuid := gen_random_uuid(); cb uuid := gen_random_uuid(); ua uuid := gen_random_uuid(); ue uuid := gen_random_uuid(); ua2 uuid := gen_random_uuid(); ub uuid := gen_random_uuid(); us uuid := gen_random_uuid(); r text := '';
begin
  insert into public.companies(id,name,prefix) values (ca,'Comercio A','CA'),(cb,'Comercio B','CB');
  insert into auth.users(id,email) values (ua,'1@t.l'),(ue,'2@t.l'),(ua2,'3@t.l'),(ub,'4@t.l'),(us,'5@t.l');
  insert into public.profiles(id,company_id,role,name,username) values (ua,ca,'admin','Admin A','t.n.a'),(ue,ca,'empleado','Vend A','t.n.e'),(ua2,ca,'admin','Admin A2','t.n.a2'),(ub,cb,'empleado','Vend B','t.n.b'),(us,null,'super','Super','t.n.s');
  perform set_config('request.jwt.claims', json_build_object('sub',ua,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  begin perform public.set_user_menus(ue, '["vender","ventas"]'); r := r||' | admin limita a su vendedor: OK'; exception when others then r := r||' | ADMIN NO PUDO: '||sqlerrm; end;
  begin perform public.set_user_menus(ua2, '["vender"]'); r := r||' | ADMIN LIMITÓ A OTRO ADMIN'; exception when others then r := r||' | admin no limita a otro admin: OK'; end;
  begin perform public.set_user_menus(ua, '["vender"]'); r := r||' | ADMIN SE LIMITÓ A SÍ MISMO'; exception when others then r := r||' | admin no cambia su propio menú: OK'; end;
  begin perform public.set_user_menus(ub, '["vender"]'); r := r||' | ADMIN TOCÓ USUARIO DE B'; exception when others then r := r||' | no toca usuarios de B: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',ue,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  r := r||' | whoami del vendedor trae: '||(public.whoami()->'menus')::text;
  begin perform public.set_user_menus(ue, '["vender","ventas","caja","inventario","clientes"]'); r := r||' | VENDEDOR SE DESBLOQUEÓ'; exception when others then r := r||' | vendedor no se desbloquea: OK'; end;
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub',us,'role','authenticated','aal','aal2')::text, true); execute 'set local role authenticated';
  perform public.set_user_menus(ua2, '["inicio","vender","reportes","hackeo"]'); r := r||' | super bloquea a un admin: '||(select menus::text from public.profiles where id=ua2);
  begin perform public.set_user_menus(ua2, '[]'); r := r||' | ACEPTÓ VACÍO'; exception when others then r := r||' | exige al menos una sección: OK'; end;
  perform public.update_user(ua2, 'Admin A2', 'empleado'); r := r||' | al cambiar de rol se restablece: '||coalesce((select menus::text from public.profiles where id=ua2),'null');
  execute 'reset role';
  raise exception 'RESULTADO:%', r;
end $$;
