SET LOCAL search_path=pg_catalog, public, ea, pg_temp;

CREATE OR REPLACE FUNCTION ea.files(uid integer, op text, p jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
  f ea.uploads%ROWTYPE;
  n integer := (p->>'part')::integer;
  data bytea;
BEGIN
  IF op='upload' THEN
    PERFORM pg_advisory_xact_lock(71352,1);
    DELETE FROM ea.uploads WHERE attachment IS NULL AND created<now()-interval '2 hours';
    IF (SELECT coalesce(sum(bytes),0) FROM ea.uploads)+(p->>'size')::integer>134217728
       OR (SELECT count(*) FROM ea.uploads WHERE attachment IS NULL AND owner_id=uid)>=40 THEN
      RETURN '{"error":"무료 저장 공간 또는 대기 파일 한도에 도달했습니다.","status":409}';
    END IF;
    INSERT INTO ea.uploads(owner_id,filename,bytes) VALUES(uid,p->>'name',(p->>'size')::integer) RETURNING * INTO f;
    RETURN jsonb_build_object('id',f.id);
  ELSIF op='part' THEN
    SELECT * INTO STRICT f FROM ea.uploads WHERE id=(p->>'upload')::uuid AND owner_id=uid AND attachment IS NULL FOR UPDATE;
    data:=decode(p->>'payload','base64');
    IF n<0 OR n*393216>=f.bytes OR length(data)<>least(393216,f.bytes-n*393216) THEN
      RETURN '{"error":"첨부파일 크기를 확인하세요."}';
    END IF;
    INSERT INTO ea.parts(upload,part,payload) VALUES(f.id,n,data) ON CONFLICT(upload,part) DO UPDATE SET payload=excluded.payload;
    RETURN '{"ok":true}';
  ELSIF op='download' THEN
    SELECT u.* INTO STRICT f FROM ea.uploads u JOIN approvals_attachment a ON a.id=u.attachment
      WHERE a.id=(p->>'id')::bigint AND ea.visible(uid,a.document_id);
    SELECT payload INTO STRICT data FROM ea.parts WHERE upload=f.id AND part=n;
    RETURN jsonb_build_object('payload',encode(data,'base64'));
  END IF;
  RAISE insufficient_privilege;
END $$;

CREATE OR REPLACE FUNCTION ea.run(session_hash text, op text, p jsonb, fresh text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,ea,pg_temp AS $$
DECLARE uid integer;
BEGIN
 IF op IN ('signup','login') THEN RETURN ea.accounts(NULL,op,p,fresh); END IF;
 IF op='logout' THEN
   DELETE FROM ea.sessions WHERE digest=session_hash;
   RETURN '{"ok":true}';
 END IF;
 SELECT s.member INTO uid FROM ea.sessions s JOIN auth_user u ON u.id=s.member
   WHERE s.digest=session_hash AND s.expires>now() AND u.is_active;
 IF NOT FOUND THEN RETURN '{"error":"로그인해 주세요.","status":401}'; END IF;
 CASE
   WHEN op IN ('profile','me','members','group','password') THEN RETURN ea.accounts(uid,op,p,fresh);
   WHEN op='list' THEN RETURN ea.list_docs(uid);
   WHEN op='detail' THEN RETURN ea.detail(uid,(p->>'id')::bigint);
   WHEN op IN ('submit','draft','withdraw','approve','reject') THEN RETURN ea.change_doc(uid,op,p);
   WHEN op IN ('upload','part','download') THEN RETURN ea.files(uid,op,p);
   ELSE RAISE insufficient_privilege;
 END CASE;
END $$;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ea FROM PUBLIC;
GRANT USAGE ON SCHEMA ea TO ea_gateway;
GRANT EXECUTE ON FUNCTION ea.run(text,text,jsonb,text) TO ea_gateway;
