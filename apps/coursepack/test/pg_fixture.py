"""Ephemeral CI database. Exercise the same parameterized SQL as the deployed HTTP adapter."""
import json,os,re,sys
import psycopg
from psycopg.rows import dict_row
msg=json.loads(sys.argv[1])
args=[]
def slot(m):
    args.append(msg['params'][int(m[1])-1])
    return '%s'
query=re.sub(r'\$(\d+)',slot,msg['query'])
with psycopg.connect(os.environ['COURSEPACK_TEST_PG'],row_factory=dict_row) as c:
    cur=c.execute(query,args)
    print(json.dumps(cur.fetchall() if cur.description else [],default=str))
